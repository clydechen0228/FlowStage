import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FFMPEG_BIN } from './ffmpegBin';
import { probeMediaDuration } from './mediaRenderer';
import { invokeTtsOrNull } from './providers';
import type { DialogueLine, StudioProject } from '../shared/studioTypes';

const execFileAsync = promisify(execFile);

const SPEAKER_GUIDE_PITCH_HZ: Record<string, number> = {
  Charon: 185,
  Fenrir: 160,
  Puck: 255,
  Kore: 300,
  Aoede: 280,
};

export const DEFAULT_COMIC_VOICE_CAST: Record<string, string> = {
  旁白: 'Charon',
  林默: 'Puck',
  周铁山: 'Fenrir',
  金军斥候: 'Kore',
  掌柜: 'Aoede',
};

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseDialogueScriptText(
  raw: string,
  voiceCast: Record<string, string> = DEFAULT_COMIC_VOICE_CAST,
): DialogueLine[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line, idx) => {
    const match = /^[【\[]([^】\]]+)[】\]]\s*[:：]?\s*(.+)$/.exec(line);
    if (match) {
      const speaker = match[1].trim();
      const text = match[2].trim();
      const voiceId = voiceCast[speaker] || DEFAULT_COMIC_VOICE_CAST[speaker] || 'Aoede';
      return { id: `dl_${idx + 1}`, speaker, voiceId, text };
    }
    return {
      id: `dl_${idx + 1}`,
      speaker: '旁白',
      voiceId: voiceCast['旁白'] || 'Charon',
      text: line,
    };
  });
}

/**
 * Multi-character cast TTS synthesizer: renders each speaker line with its assigned voice
 * (falling back gracefully to distinct per-speaker studio cadence when API quota is unavailable),
 * stitches them cleanly with dramatic 0.22s pauses, and emits speaker-prefixed SRT subtitles.
 */
export async function synthesizeMultiCastNarration(
  lines: DialogueLine[],
  shotDurations?: number[],
): Promise<{
  bytes: Buffer;
  durationSec: number;
  srt: string;
  model: string;
  sourceMode: 'live_ai' | 'local_studio';
}> {
  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-multicast-'));
  const lockToShots = Array.isArray(shotDurations) && shotDurations.length === lines.length;
  try {
    const segPaths: string[] = [];
    const srtBlocks: string[] = [];
    let cursor = 0;
    let liveCount = 0;
    let lastLiveModel = '';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const rawFile = path.join(work, `raw-${i}.mp3`);
      const segFile = path.join(work, `line-${i}.mp3`);
      let rawDur = 0;

      const styleHint = line.speaker === '旁白'
        ? '沉稳厚重的影视史诗旁白男声，语速平稳自然，富有画面感'
        : `角色「${line.speaker}」现场影视对白，情绪克制坚定、自然口语化不僵硬`;

      const live = await invokeTtsOrNull({
        text: line.text,
        voiceId: line.voiceId || 'Aoede',
        styleHint,
      });

      if (live) {
        await writeFile(rawFile, live.bytes);
        rawDur = live.durationSec;
        liveCount += 1;
        lastLiveModel = live.model;
      } else {
        const estDur = Math.max(2.4, Math.min(5.5, Math.round((line.text.length / 4.2) * 10) / 10));
        const pitch = SPEAKER_GUIDE_PITCH_HZ[line.voiceId] || 220;
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${pitch}:duration=${estDur}`,
            '-af',
            'volume=0.04,tremolo=f=4.5:d=0.65,afade=t=in:st=0:d=0.12',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '160k',
            '-y',
            rawFile,
          ],
          { timeout: 20000 },
        );
        rawDur = await probeMediaDuration(rawFile);
      }

      const cleanSubtitle =
        line.speaker === '旁白' ? line.text : `${line.speaker}：${line.text}`;

      if (lockToShots) {
        const slotDur = Math.max(2, Number(shotDurations![i]) || 6);
        const leadInSec = 0.15;
        const maxSpeechDur = Math.max(1.2, slotDur - leadInSec - 0.15);
        const speedFactor = rawDur > maxSpeechDur ? Math.min(1.28, rawDur / maxSpeechDur) : 1.0;
        const fittedDur = rawDur / speedFactor;
        const afParts = [
          'aresample=44100',
          'aformat=channel_layouts=stereo',
          ...(speedFactor > 1.01 ? [`atempo=${speedFactor.toFixed(3)}`] : []),
          `adelay=${Math.round(leadInSec * 1000)}|${Math.round(leadInSec * 1000)}`,
          'apad',
        ];
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            '-i',
            rawFile,
            '-af',
            afParts.join(','),
            '-t',
            String(slotDur),
            '-c:a',
            'libmp3lame',
            '-b:a',
            '160k',
            '-y',
            segFile,
          ],
          { timeout: 25000 },
        );
        segPaths.push(segFile);
        const start = cursor + leadInSec;
        const end = Math.min(cursor + slotDur - 0.08, start + fittedDur);
        srtBlocks.push(
          `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(Math.max(start + 0.5, end))}\n${cleanSubtitle}`,
        );
        cursor += slotDur;
      } else {
        await writeFile(segFile, await readFile(rawFile));
        segPaths.push(segFile);
        const start = cursor;
        const end = cursor + rawDur;
        srtBlocks.push(
          `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${cleanSubtitle}`,
        );
        cursor = end;

        // Add a crisp 0.22s dramatic pause between speakers
        if (i < lines.length - 1) {
          const pauseFile = path.join(work, `pause-${i}.mp3`);
          await execFileAsync(
            FFMPEG_BIN,
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-nostdin',
              '-f',
              'lavfi',
              '-i',
              'anullsrc=r=44100:cl=stereo',
              '-t',
              '0.22',
              '-c:a',
              'libmp3lame',
              '-b:a',
              '160k',
              '-y',
              pauseFile,
            ],
            { timeout: 15000 },
          );
          segPaths.push(pauseFile);
          cursor += 0.22;
        }
      }
    }

    const listPath = path.join(work, 'concat.txt');
    await writeFile(
      listPath,
      segPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    );
    const outPath = path.join(work, 'multicast.mp3');
    await execFileAsync(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-c:a',
        'libmp3lame',
        '-b:a',
        '160k',
        '-y',
        outPath,
      ],
      { timeout: 45000 },
    );

    const bytes = await readFile(outPath);
    const durationSec = await probeMediaDuration(outPath);
    return {
      bytes,
      durationSec,
      srt: srtBlocks.join('\n\n') + '\n',
      model: liveCount > 0 ? `${lastLiveModel} (多角色分声线 ${lines.length} 句)` : `flowstage-multicast-guide (${lines.length} 句)`,
      sourceMode: liveCount > 0 ? 'live_ai' : 'local_studio',
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export interface ShotVoiceSlot {
  durationSec: number;
  turns: Array<{ speaker: string; voiceId: string; text: string }>;
}

/**
 * Synthesize per-shot multi-character alternating dialogue turns strictly aligned to each
 * shot's timeline window [shotStart, shotStart + durationSec], emitting per-turn SRT subtitles.
 */
export async function synthesizeShotAlignedMultiCast(
  slots: ShotVoiceSlot[],
): Promise<{
  bytes: Buffer;
  durationSec: number;
  srt: string;
  model: string;
  sourceMode: 'live_ai' | 'local_studio';
}> {
  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-shotcast-'));
  try {
    const shotSegPaths: string[] = [];
    const srtBlocks: string[] = [];
    let cursor = 0;
    let srtIdx = 1;
    let liveCount = 0;
    let totalTurns = 0;
    let lastLiveModel = '';

    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      const slot = slots[sIdx];
      const slotDur = Math.max(2, Number(slot.durationSec) || 6);
      const turns = (slot.turns || []).filter((t) => t.text?.trim());
      const shotFile = path.join(work, `shot-${sIdx}.mp3`);

      if (!turns.length) {
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            '-f',
            'lavfi',
            '-i',
            'anullsrc=r=44100:cl=stereo',
            '-t',
            String(slotDur),
            '-c:a',
            'libmp3lame',
            '-b:a',
            '160k',
            '-y',
            shotFile,
          ],
          { timeout: 15000 },
        );
        shotSegPaths.push(shotFile);
        cursor += slotDur;
        continue;
      }

      const turnFiles: Array<{ path: string; dur: number; speaker: string; text: string }> = [];
      for (let tIdx = 0; tIdx < turns.length; tIdx++) {
        const turn = turns[tIdx];
        totalTurns++;
        const rawTurnPath = path.join(work, `s${sIdx}-t${tIdx}.mp3`);
        const styleHint =
          turn.speaker === '旁白'
            ? '沉稳厚重的影视史诗旁白男声，语速平稳自然，富有画面感'
            : `角色「${turn.speaker}」现场影视对白，情绪克制坚定、自然口语化不僵硬`;

        const live = await invokeTtsOrNull({
          text: turn.text,
          voiceId: turn.voiceId || 'Aoede',
          styleHint,
        });

        let rawDur = 0;
        if (live) {
          await writeFile(rawTurnPath, live.bytes);
          rawDur = live.durationSec;
          liveCount++;
          lastLiveModel = live.model;
        } else {
          const estDur = Math.max(1.6, Math.min(4.2, Math.round((turn.text.length / 4.4) * 10) / 10));
          const pitch = SPEAKER_GUIDE_PITCH_HZ[turn.voiceId] || 220;
          await execFileAsync(
            FFMPEG_BIN,
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-nostdin',
              '-f',
              'lavfi',
              '-i',
              `sine=frequency=${pitch}:duration=${estDur}`,
              '-af',
              'volume=0.04,tremolo=f=4.5:d=0.65,afade=t=in:st=0:d=0.1',
              '-c:a',
              'libmp3lame',
              '-b:a',
              '160k',
              '-y',
              rawTurnPath,
            ],
            { timeout: 20000 },
          );
          rawDur = await probeMediaDuration(rawTurnPath);
        }
        turnFiles.push({ path: rawTurnPath, dur: rawDur, speaker: turn.speaker, text: turn.text.trim() });
      }

      // Concatenate turns inside this shot with 0.14s conversational beat
      const turnConcatList: string[] = [];
      const beatSec = 0.14;
      for (let tIdx = 0; tIdx < turnFiles.length; tIdx++) {
        turnConcatList.push(`file '${turnFiles[tIdx].path.replace(/'/g, "'\\''")}'`);
        if (tIdx < turnFiles.length - 1) {
          const beatPath = path.join(work, `s${sIdx}-beat-${tIdx}.mp3`);
          await execFileAsync(
            FFMPEG_BIN,
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-nostdin',
              '-f',
              'lavfi',
              '-i',
              'anullsrc=r=44100:cl=stereo',
              '-t',
              String(beatSec),
              '-c:a',
              'libmp3lame',
              '-b:a',
              '160k',
              '-y',
              beatPath,
            ],
            { timeout: 15000 },
          );
          turnConcatList.push(`file '${beatPath.replace(/'/g, "'\\''")}'`);
        }
      }

      const rawShotCombo = path.join(work, `shot-combo-${sIdx}.mp3`);
      if (turnFiles.length === 1) {
        await writeFile(rawShotCombo, await readFile(turnFiles[0].path));
      } else {
        const listF = path.join(work, `shot-list-${sIdx}.txt`);
        await writeFile(listF, turnConcatList.join('\n'), 'utf8');
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            listF,
            '-c:a',
            'libmp3lame',
            '-b:a',
            '160k',
            '-y',
            rawShotCombo,
          ],
          { timeout: 25000 },
        );
      }

      const totalRaw = turnFiles.reduce((a, b) => a + b.dur, 0) + Math.max(0, turnFiles.length - 1) * beatSec;
      const leadInSec = 0.12;
      const maxSpeechDur = Math.max(1.2, slotDur - leadInSec - 0.12);
      const speedFactor = totalRaw > maxSpeechDur ? Math.min(1.32, totalRaw / maxSpeechDur) : 1.0;

      const afParts = [
        'aresample=44100',
        'aformat=channel_layouts=stereo',
        ...(speedFactor > 1.01 ? [`atempo=${speedFactor.toFixed(3)}`] : []),
        `adelay=${Math.round(leadInSec * 1000)}|${Math.round(leadInSec * 1000)}`,
        'apad',
      ];
      await execFileAsync(
        FFMPEG_BIN,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostdin',
          '-i',
          rawShotCombo,
          '-af',
          afParts.join(','),
          '-t',
          String(slotDur),
          '-c:a',
          'libmp3lame',
          '-b:a',
          '160k',
          '-y',
          shotFile,
        ],
        { timeout: 25000 },
      );
      shotSegPaths.push(shotFile);

      // Emit exact per-turn SRT cues inside [cursor, cursor + slotDur]
      let turnCursor = cursor + leadInSec;
      for (const tf of turnFiles) {
        const fittedDur = tf.dur / speedFactor;
        const tStart = turnCursor;
        const tEnd = Math.min(cursor + slotDur - 0.06, tStart + fittedDur);
        const subText = tf.speaker === '旁白' ? tf.text : `${tf.speaker}：${tf.text}`;
        srtBlocks.push(
          `${srtIdx++}\n${formatSrtTime(tStart)} --> ${formatSrtTime(Math.max(tStart + 0.4, tEnd))}\n${subText}`,
        );
        turnCursor = tEnd + beatSec / speedFactor;
      }
      cursor += slotDur;
    }

    const masterList = path.join(work, 'master-concat.txt');
    await writeFile(
      masterList,
      shotSegPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    );
    const outPath = path.join(work, 'shotcast.mp3');
    await execFileAsync(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        masterList,
        '-c:a',
        'libmp3lame',
        '-b:a',
        '160k',
        '-y',
        outPath,
      ],
      { timeout: 45000 },
    );

    const bytes = await readFile(outPath);
    const durationSec = await probeMediaDuration(outPath);
    return {
      bytes,
      durationSec,
      srt: srtBlocks.join('\n\n') + '\n',
      model:
        liveCount > 0
          ? `${lastLiveModel} (逐镜多角色对白 ${totalTurns} 句)`
          : `flowstage-shotcast-guide (${totalTurns} 句)`,
      sourceMode: liveCount > 0 ? 'live_ai' : 'local_studio',
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * 60-second (10-shot x 6s) serialized dynamic comic drama inspired by "持械入宋":
 * 《铁火入汴梁 · 第1集：雨夜惊雷》
 */
export function buildIronSongEpisode1Project(): StudioProject {
  const now = new Date().toISOString();
  const dialogueScript: DialogueLine[] = [
    { id: 'dl_1', speaker: '旁白', voiceId: 'Charon', text: '宣和七年冬，暴雨砸在汴梁城外的破败官道上。' },
    { id: 'dl_2', speaker: '旁白', voiceId: 'Charon', text: '林默一睁眼，怀里还紧抱着刚调试完的现代战术装备箱。' },
    { id: 'dl_3', speaker: '周铁山', voiceId: 'Fenrir', text: '来者何人！金军夜袭在即，还不速速退入破庙！' },
    { id: 'dl_4', speaker: '林默', voiceId: 'Puck', text: '宋朝禁军？山文甲……我真带着这身家伙穿到北宋了？' },
    { id: 'dl_5', speaker: '金军斥候', voiceId: 'Kore', text: '庙里还有活口！放火箭，一个不留！' },
    { id: 'dl_6', speaker: '林默', voiceId: 'Puck', text: '都闭眼！让这帮骑兵见识一下三千流明强光爆闪！' },
    { id: 'dl_7', speaker: '旁白', voiceId: 'Charon', text: '冷白光柱撕裂千年黑夜，铁骑瞬间受惊人立而起！' },
    { id: 'dl_8', speaker: '林默', voiceId: 'Puck', text: '复合碳纤维重弩上弦，红外瞄准锁定——放！' },
    { id: 'dl_9', speaker: '周铁山', voiceId: 'Fenrir', text: '百步之外一箭断旗杆！壮士，你这究竟是何等神兵？！' },
    { id: 'dl_10', speaker: '林默', voiceId: 'Puck', text: '这只是开胃菜。想守住汴梁，天亮之前跟我去铁匠铺！' },
  ];

  const fullScript = dialogueScript.map((d) => `【${d.speaker}】${d.text}`).join('\n');

  return {
    id: 'proj_song_ep1',
    title: '铁火入汴梁 · 第1集：雨夜惊雷 (60秒漫剧测试)',
    seriesId: 'series_iron_song',
    seriesTitle: '铁火入汴梁（持械入宋漫剧）',
    episodeNumber: 1,
    comicStyleMode: true,
    genre: 'narrative_short',
    aspectRatio: '16:9',
    targetDurationSec: 60,
    targetShotSec: 6,
    pacing: 'dynamic',
    premise:
      '现代军迷工程师林默携带装有强光战术手电、碳纤维复合重弩与便携工具的装备箱，意外穿越到北宋宣和七年雨夜的汴梁城外。在破庙遭遇金军夜袭斥候时，他用三千流明爆闪与精准重弩震撼北宋禁军教头周铁山，拉开以现代工业改写汴梁命运的序幕。',
    screenplay: {
      logline: '宣和七年雨夜，携带现代战术装备的林默初入北宋，一束强光与一记重弩在破庙外震慑金军铁骑。',
      theme: '现代工业与北宋风骨的硬核碰撞，热血守城连续剧开篇。',
      emotionalArc: '雨夜悬疑穿越 → 生死危机压迫 → 现代器械降维反杀 → 铁血结盟留钩子',
      acts: [
        {
          act: 'Act I · 开场立意',
          beatTitle: '雨夜入宋，破庙逢险',
          summary: '宣和七年暴雨夜，林默携现代装备箱苏醒，遇宋军教头周铁山与逼近的金军斥候。',
          targetSeconds: 24,
        },
        {
          act: 'Act II · 递进展开',
          beatTitle: '强光破夜，重弩立威',
          summary: '三千流明战术强光惊退战马，红外瞄准复合弩百步断旗，震撼宋军与金兵。',
          targetSeconds: 24,
        },
        {
          act: 'Act III · 收束余韵',
          beatTitle: '铁火结盟，下集钩子',
          summary: '周铁山震惊抱拳，林默望向远方汴梁城火光，约定天亮前改造兵器库。',
          targetSeconds: 12,
        },
      ],
      fullScript,
      ingredients: [
        {
          id: 'ing_song_linmo',
          kind: 'character',
          name: '林默（现代军迷男主）',
          summary: '28岁现代机械工程师，黑色防水战术冲锋衣、战术背心、眼神冷静锐利。',
          visualPrompt:
            'Chinese guoman thick-painted anime style, 28-year-old modern male engineer in matte black tactical windbreaker and chest rig, sharp resolute eyes, rain droplets on hair, dramatic rim lighting',
          continuityRules: '每集保持短黑发、黑色战术冲锋衣与左肩战术手电扣件不变。',
        },
        {
          id: 'ing_song_weapon',
          kind: 'prop',
          name: '碳纤维复合重弩 & 三千流明强光手电',
          summary: '哑光碳纤维战术重弩配红色激光瞄点，及冷白强光战术手电。',
          visualPrompt:
            'High-detail Chinese comic prop sheet, matte carbon-fiber tactical compound crossbow with red dot sight and 3000-lumen cold-white tactical flashlight, metallic rain sheen',
          continuityRules: '现代工业哑光黑金属质感，与宋代冷兵器形成强烈视觉反差。',
        },
        {
          id: 'ing_song_zhou',
          kind: 'character',
          name: '周铁山（北宋禁军教头）',
          summary: '40岁北宋老将，身披玄铁山文甲与褪色红披风，手持红缨长枪，面容坚毅沧桑。',
          visualPrompt:
            'Chinese guoman realistic ink-wash anime style, 40-year-old Northern Song dynasty veteran officer wearing iron Shanwen armor and weathered crimson cloak, holding a steel spear in heavy rain',
          continuityRules: '保留眉骨伤疤、玄铁山文甲与红缨长枪特征。',
        },
        {
          id: 'ing_song_temple',
          kind: 'location',
          name: '汴梁城外雨夜破庙与泥泞官道',
          summary: '飞檐残瓦、摇曳红灯笼、暴雨倾盆、远景隐约可见汴梁城墙烽火。',
          visualPrompt:
            'Northern Song dynasty ruined roadside temple outside Bianliang at night, curved tiled eaves, swaying red paper lantern, heavy torrential rain, ink-wash atmospheric guoman background',
          continuityRules: '冷蓝雨夜底色搭配暖红灯笼与现代冷白强光的三色对比。',
        },
      ],
      generatedBy: 'flowstage-iron-song-seed-v1',
      updatedAt: now,
    },
    conception: {
      title: '铁火入汴梁 · 漫剧视觉总纲',
      narrativeArc: '前 18 秒快速建立穿越与夜袭生死局，中段 24 秒通过强光与重弩制造爽点高潮，尾声 18 秒确立结盟与下集钩子。',
      visualStyle: '国漫厚涂水墨风 + 2.5D 漫剧高燃动效（速度线、震屏、急推、火星硝烟与古风卷轴花字）。',
      colorPalette: '玄墨夜蓝 (#0f1117)、宋韵朱砂红 (#d9483b)、火光琥珀金 (#f0a538)、现代强光冷白 (#f5ebd6)。',
      hexSwatches: ['#0f1117', '#d9483b', '#f0a538', '#f5ebd6'],
      cameraLanguage: '快节奏 6 秒一镜，开场卷轴定场，冲突段落采用急推（Zoom Punch）与震屏（Screen Shake）放大冲击力。',
      transitionStyle: '硬切为主，情绪爆发点配合震屏与火光闪白。',
      soundDirection: '暴雨雷鸣底噪 + 4 角色差异化配音 + 强光开关脆响与重弩破空音。',
      musicDirection: '中式古风战鼓与低音弦乐脉冲推进。',
      scriptReview: '10 镜 × 6 秒 = 精准 60 秒标准漫剧单集节奏，适合直接测试连续剧出片。',
      defaultRoute: 'keyframes_video',
      approved: true,
      generatedBy: 'flowstage-iron-song-seed-v1',
      updatedAt: now,
    },
    storyboard: [
      {
        id: 'song_shot_1',
        index: 0,
        timestamp: '00:00 - 00:06',
        durationSec: 6,
        purpose: '卷轴开篇，确立宣和七年汴梁雨夜时代背景',
        shotSize: 'EWS 远景',
        cameraMotion: 'dolly-in',
        lens: '24mm 广角',
        transition: 'fade-black',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_temple'],
        visualScene: '宣和七年冬暴雨夜，汴梁城外官道泥泞，残破古庙飞檐下红灯笼在狂风中剧烈摇晃。',
        spokenVoiceover: dialogueScript[0].text,
        onScreenText: '宣和七年 · 铁火入汴梁',
        comicEffect: 'scroll_title',
        comicOverlayText: '卷一 · 铁火入汴梁',
        soundEffect: '暴雨倾盆与闷雷滚过',
        artDirection: {
          prompt: 'Guoman ink-wash wide shot of ruined Northern Song temple outside Bianliang in heavy rain, glowing red lantern',
          negativePrompt: 'text, watermark, blurry',
          veoFlowPrompt: 'Wide cinematic Chinese guoman anime shot of a Northern Song roadside temple in torrential winter rain at night, swaying red lantern, ink-wash storm clouds, slow dolly-in.',
          motionNotes: '缓慢推进确立压抑雨夜氛围',
          lightingNotes: '冷蓝雷光 + 孤灯朱红',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_2',
        index: 1,
        timestamp: '00:06 - 00:12',
        durationSec: 6,
        purpose: '男主林默携现代装备箱苏醒',
        shotSize: 'MCU 近景',
        cameraMotion: 'dolly-in',
        lens: '50mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_linmo', 'ing_song_weapon'],
        visualScene: '破庙门廊阴影下，林默猛然睁眼，雨水顺着黑色战术冲锋衣滑落，怀中死死护着哑光黑装备箱。',
        spokenVoiceover: dialogueScript[1].text,
        onScreenText: '现代军迷 · 意外入宋',
        comicEffect: 'rain_noir',
        comicOverlayText: '暴雨夜 · 装备箱在手',
        soundEffect: '急促呼吸声与金属箱卡扣轻响',
        artDirection: {
          prompt: 'Guoman medium close-up of Lin Mo in black tactical jacket clutching a matte black equipment case in rain',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Chinese anime medium close-up of a young man in matte black tactical windbreaker waking up inside a dark Song dynasty temple, clutching a modern metal gear case, pouring rain outside, slow push-in.',
          motionNotes: '微推聚焦眼神与现代装备箱反差',
          lightingNotes: '冷月侧逆光勾勒轮廓',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_3',
        index: 2,
        timestamp: '00:12 - 00:18',
        durationSec: 6,
        purpose: '北宋禁军教头周铁山持枪登场警告',
        shotSize: 'MS 中景',
        cameraMotion: 'pan-right',
        lens: '35mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_zhou', 'ing_song_temple'],
        visualScene: '火堆旁，身披残破山文甲的周铁山猛然横起红缨长枪，枪尖直指门口，甲片沾满雨水与血渍。',
        spokenVoiceover: dialogueScript[2].text,
        onScreenText: '北宋禁军 · 周铁山',
        comicEffect: 'zoom_punch',
        comicOverlayText: '来者何人？！',
        soundEffect: '长枪顿地铿锵作响',
        artDirection: {
          prompt: 'Guoman anime medium shot of Northern Song veteran officer Zhou Tieshan in Shanwen armor aiming a spear by campfire',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Dramatic Chinese guoman medium shot of a scarred Northern Song officer in iron Shanwen armor raising a red-tasseled spear beside flickering firelight, intense zoom punch.',
          motionNotes: '急推强调武将压迫感',
          lightingNotes: '火堆暖橙主光',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_4',
        index: 3,
        timestamp: '00:18 - 00:24',
        durationSec: 6,
        purpose: '林默确认穿越，观察宋甲与现代装备对比',
        shotSize: 'CU 特写',
        cameraMotion: 'dolly-out',
        lens: '85mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_linmo', 'ing_song_weapon'],
        visualScene: '林默迅速冷静下来，手指扣开装备箱，冷白战术手电与碳纤维重弩在火光中泛出冰冷金属光泽。',
        spokenVoiceover: dialogueScript[3].text,
        onScreenText: '山文甲 vs 现代战术装备',
        comicEffect: 'ember_sparks',
        comicOverlayText: '现代工业 · 降临北宋',
        soundEffect: '金属卡扣咔哒弹开',
        artDirection: {
          prompt: 'Close-up of matte black carbon compound crossbow and tactical flashlight gleaming beside ancient Song campfire embers',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Cinematic anime close-up of hands opening a modern tactical case revealing a carbon-fiber compound crossbow and high-lumen flashlight with floating fire embers.',
          motionNotes: '微拉展示全套现代器械',
          lightingNotes: '暖火光与冷金属反光',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_5',
        index: 4,
        timestamp: '00:24 - 00:30',
        durationSec: 6,
        purpose: '金军夜袭斥候逼近，危机爆发',
        shotSize: 'WS 全景',
        cameraMotion: 'tracking',
        lens: '28mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_temple'],
        visualScene: '官道尽头十余名金军骑兵举着火把疾驰逼近，箭矢上燃起烈火，直扑破庙！',
        spokenVoiceover: dialogueScript[4].text,
        onScreenText: '金军夜袭 · 火箭齐发',
        comicEffect: 'speed_lines',
        comicOverlayText: '敌袭！放火箭！',
        soundEffect: '密集马蹄声与弓弦拉满',
        artDirection: {
          prompt: 'Dynamic guoman wide shot of Jurchen cavalry charging through rain with flaming torches and arrows toward a dark temple',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'High-energy Chinese comic wide tracking shot of armored cavalry galloping through night rain with flaming torches, manga speed lines, embers flying.',
          motionNotes: '高速追踪配合漫画速度线',
          lightingNotes: '暗夜火把烈焰红光',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_6',
        index: 5,
        timestamp: '00:30 - 00:36',
        durationSec: 6,
        purpose: '林默举起三千流明强光手电准备爆闪',
        shotSize: 'CU 特写',
        cameraMotion: 'dolly-in',
        lens: '50mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_linmo', 'ing_song_weapon'],
        visualScene: '林默一步跨出庙门，大拇指重重按下战术手电尾盖，嘴角扬起冷峻弧度。',
        spokenVoiceover: dialogueScript[5].text,
        onScreenText: '3000 流明 · 强光爆闪',
        comicEffect: 'zoom_punch',
        comicOverlayText: '三千流明 · 爆闪！',
        soundEffect: '战术开关清脆咔哒一声',
        artDirection: {
          prompt: 'Dramatic guoman close-up of Lin Mo pressing the tail switch of a tactical flashlight in heavy rain',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Intense Chinese anime close-up of Lin Mo stepping into the rain, thumb pressing a tactical flashlight switch, explosive zoom-in.',
          motionNotes: '极限急推制造爆发前停顿',
          lightingNotes: '手电镜片骤然亮起白芒',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_7',
        index: 6,
        timestamp: '00:36 - 00:42',
        durationSec: 6,
        purpose: '强光撕裂雨夜，金军战马受惊阵脚大乱',
        shotSize: 'WS 全景',
        cameraMotion: 'handheld',
        lens: '24mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_temple', 'ing_song_weapon'],
        visualScene: '一道刺目冷白光柱如天雷降世刺穿雨幕，冲在最前的金军战马惨嘶人立，骑兵捂眼坠马！',
        spokenVoiceover: dialogueScript[6].text,
        onScreenText: '轰——！白光破夜',
        comicEffect: 'screen_shake',
        comicOverlayText: '轰——！天雷降世？！',
        soundEffect: '高频爆闪蜂鸣与战马受惊嘶鸣',
        artDirection: {
          prompt: 'Blinding cold-white tactical light beam cutting through Song dynasty night rain, armored horses rearing in panic',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Explosive Chinese comic scene of a blinding white tactical spotlight beam slicing through pouring rain, panicking cavalry horses rearing back, dramatic screen shake.',
          motionNotes: '高燃震屏表现视觉冲击',
          lightingNotes: '极强冷白光柱撕裂黑夜',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_8',
        index: 7,
        timestamp: '00:42 - 00:48',
        durationSec: 6,
        purpose: '林默端起复合重弩，红点瞄准百步断旗',
        shotSize: 'MCU 近景',
        cameraMotion: 'pan-left',
        lens: '85mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_linmo', 'ing_song_weapon'],
        visualScene: '林默单膝跪地，碳纤维复合重弩稳稳抵肩，一抹细小红外激光精准锁定百步外金军狼头旗杆，碳箭破空疾射！',
        spokenVoiceover: dialogueScript[7].text,
        onScreenText: '红外锁定 · 百步穿杨',
        comicEffect: 'ink_flash',
        comicOverlayText: '嗖——！一箭断旗！',
        soundEffect: '复合弩弓弦爆鸣与箭矢撕裂空气',
        artDirection: {
          prompt: 'Guoman close-up of Lin Mo aiming a carbon-fiber compound crossbow with red laser dot in pouring rain, dynamic ink slash',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Stylish Chinese guoman action shot of Lin Mo kneeling in rain aiming a tactical compound crossbow with glowing red laser sight, firing an arrow with calligraphic ink-flash streak.',
          motionNotes: '水墨剑气闪击增强破空速度感',
          lightingNotes: '红外激光红点 + 冷雨反光',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_9',
        index: 8,
        timestamp: '00:48 - 00:54',
        durationSec: 6,
        purpose: '周铁山与宋兵震骇，敌军仓皇退走',
        shotSize: 'MCU 近景',
        cameraMotion: 'dolly-in',
        lens: '50mm',
        transition: 'cut',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_zhou', 'ing_song_temple'],
        visualScene: '狼头大旗应声折断，金军斥候误以为遭遇雷法仓皇撤退；周铁山瞪大双眼，抱拳震骇望向林默。',
        spokenVoiceover: dialogueScript[8].text,
        onScreenText: '神兵天降 · 宋将震骇',
        comicEffect: 'ember_sparks',
        comicOverlayText: '此乃何等神兵？！',
        soundEffect: '旗杆折断轰响与远去马蹄声',
        artDirection: {
          prompt: 'Guoman reaction shot of Northern Song officer Zhou Tieshan stunned in awe as glowing embers drift in the rain',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Emotional Chinese comic reaction shot of veteran Song officer Zhou Tieshan staring in awe with wide eyes, rain and warm embers drifting across frame.',
          motionNotes: '推近捕捉震惊表情与情绪高点',
          lightingNotes: '火星暖光映照铠甲',
        },
        takes: [],
        continuityStatus: 'pending',
      },
      {
        id: 'song_shot_10',
        index: 9,
        timestamp: '00:54 - 01:00',
        durationSec: 6,
        purpose: '并肩望向汴梁城方向，抛出第2集连续剧悬念钩子',
        shotSize: 'EWS 远景',
        cameraMotion: 'crane-up',
        lens: '24mm',
        transition: 'fade-black',
        productionRoute: 'keyframes_video',
        ingredientIds: ['ing_song_linmo', 'ing_song_zhou', 'ing_song_temple'],
        visualScene: '雨势渐歇，林默与周铁山并肩立于官道高坡，遥望远方汴梁城头冲天烽火；画面定格卷轴收尾。',
        spokenVoiceover: dialogueScript[9].text,
        onScreenText: '未完待续 · 第2集：铁匠铺造枪',
        comicEffect: 'scroll_title',
        comicOverlayText: '未完待续 · 下集：铁匠铺改造',
        soundEffect: '低沉战鼓重击收尾',
        artDirection: {
          prompt: 'Epic guoman wide shot of Lin Mo and Song officer standing together overlooking burning beacons on Bianliang city walls at dawn',
          negativePrompt: 'text, watermark',
          veoFlowPrompt: 'Epic Chinese anime crane-up shot of two silhouettes—a modern engineer and an armored Song officer—looking toward distant glowing fortress walls of Bianliang as dawn breaks.',
          motionNotes: '摇臂升起拉出宏大历史史诗感',
          lightingNotes: '破晓微光与远城烽火红',
        },
        takes: [],
        continuityStatus: 'pending',
      },
    ],
    audio: {
      voiceId: 'Charon',
      voiceStyle: '漫剧多角色有声剧演播',
      voiceMode: 'multi_cast',
      voiceCast: { ...DEFAULT_COMIC_VOICE_CAST },
      dialogueScript,
      voiceVolume: 1.05,
      bgmVolume: 0.28,
      autoDucking: true,
      burnSubtitles: true,
      srtSubtitles: dialogueScript
        .map((d, i) => `${i + 1}\n${formatSrtTime(i * 6 + 0.2)} --> ${formatSrtTime((i + 1) * 6 - 0.2)}\n【${d.speaker}】${d.text}`)
        .join('\n\n') + '\n',
      musicMode: 'lyria',
      musicMood: 'pulse',
      musicVocalMode: 'instrumental',
      musicStyleId: 'cinematic',
      musicEnergy: 'upbeat',
      musicLengthMode: 'clip',
      musicPrompt: '史诗古风战鼓与低沉大提琴交织的北宋雨夜热血漫剧配乐，节奏紧凑充满史诗张力，纯音乐。',
    },
    runs: [],
    createdAt: now,
    updatedAt: now,
  };
}
