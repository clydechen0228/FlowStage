import { createHash, randomUUID } from 'node:crypto';
import { db, ensureMediaBytes, listProjectArtifacts, readMediaBytes, saveMediaArtifactAndSync } from './db';
import { cloudReadCollection, cloudWriteDoc } from './cloudStore';
import { readCreativeSkills } from './modelService';
import { buildLyriaMusicPrompt } from '../shared/musicStyle';
import {
  buildIronSongEpisode1Project,
  parseDialogueScriptText,
  synthesizeMultiCastNarration,
  synthesizeShotAlignedMultiCast,
} from './comicSeries';
import {
  invokeImageGeneration,
  invokeMusicGeneration,
  invokeTextOrNull,
  invokeTtsOrNull,
  invokeVeoVideoOrNull,
  parseJsonResponse,
} from './providers';
import {
  buildSrtFromStoryboardShots,
  composeMasterTimelineMp4,
  dimensionsForAspect,
  extractLastFramePng,
  renderAnimationProgramToMp4,
  renderStillKeyframeToMp4,
  synthesizeGuideNarrationMp3,
} from './mediaRenderer';
import { creativeGuidance } from '../shared/creativeSkills';
import {
  buildProceduralMotionProgram,
  normalizeProgram,
  type AnimationProgram,
} from '../shared/animationProgram';
import {
  CAMERA_CONTROLS,
  SHOT_SIZES,
  compileGoogleFlowVeoPrompt,
  formatTimecode,
  normalizeContiguousStoryboard,
} from '../shared/directionRules';
import type {
  AspectRatio,
  BatchJobState,
  CameraMotionId,
  DirectorConception,
  FilmGenre,
  FilmPacing,
  FlowIngredient,
  ProductionRoute,
  ScreenplayPackage,
  ShotTake,
  ShotTransition,
  StoryboardShot,
  StudioProject,
  VideoRunManifest,
} from '../shared/studioTypes';

const activeBatches = new Map<string, BatchJobState>();

function buildShowcaseProject(): StudioProject {
  const now = new Date().toISOString();
  const id = 'proj_quiet_frame';

  const ingredients: FlowIngredient[] = [
    {
      id: 'ing_char_lin',
      kind: 'character',
      name: '林深 · 深夜剪辑师',
      summary: '30岁独立纪录片剪辑师，沉静克制，目光专注',
      visualPrompt:
        '30-year-old East Asian filmmaker in dark charcoal knit sweater, subtle warm rim light on cheekbone, calm introspective gaze, natural skin texture',
      continuityRules: '保持深灰针织毛衣与细框眼镜，暖色台灯从画面右侧45度勾勒轮廓，禁止夸张肢体动作',
    },
    {
      id: 'ing_loc_study',
      kind: 'location',
      name: '雨夜木质剪辑室',
      summary: '落地窗外细雨微光，室内胡桃木长桌与暖色钨丝台灯',
      visualPrompt:
        'Intimate walnut-wood editing studio at night, rain droplets streaking tall glass window, soft tungsten desk lamp contrasting cool midnight blue city bokeh outside',
      continuityRules: '窗外冷蓝雨夜与室内2700K暖光形成固定冷暖对比，桌面保持简洁胶片监视器与茶杯',
    },
    {
      id: 'ing_prop_reel',
      kind: 'prop',
      name: '黄铜胶片导片轮与温茶',
      summary: '桌面时间流逝的视觉母题',
      visualPrompt:
        'Brushed brass 16mm film roller beside a ceramic cup with subtle rising steam under warm tungsten key light, macro shallow depth of field',
      continuityRules: '黄铜质感与微弱蒸汽在特写镜头中保持一致材质反光',
    },
  ];

  const conception: DirectorConception = {
    title: '雨夜留白 · The Quiet Frame',
    narrativeArc: '从城市雨夜的喧嚣抽离 → 在一帧帧光影间找回呼吸节律 → 破晓前按下导出的笃定留白',
    visualStyle: '35mm 变形宽银幕电影质感，高反差冷暖双色温照明，浅景深与克制的呼吸感推进',
    colorPalette: '深曜夜蓝 #0d131a · 钨丝暖琥珀 #d98a3c · 雨雾青玉 #58b79c · 柔象牙白 #f3ead8',
    hexSwatches: ['#0d131a', '#d98a3c', '#58b79c', '#f3ead8'],
    cameraLanguage: '开场全景慢推建立空间关系，中段微距特写与近景捕捉手部与眼神细节，结尾缓慢拉远留出空间呼吸',
    transitionStyle: '同空间动作采用直接切换，情绪沉潜段落采用 0.5 秒柔和叠化，尾声淡黑收束',
    soundDirection: '细雨敲击玻璃的低频底噪贯穿全片，口播温润克制，留出句间停顿',
    musicDirection: '极简大提琴长音与雨夜钢琴分解和弦，随情绪在第三镜轻柔进入',
    scriptReview:
      '叙事逻辑：三幕起承转合紧凑，24秒四镜结构清晰。\n时长与节奏：总口播76字，约18.5秒自然语速，留有充足环境呼吸气口。\n连续性提示：第1、2、4镜共用林深与雨夜剪辑室 Ingredients，需锁定右侧暖光源方向。',
    defaultRoute: 'keyframes_video',
    approved: true,
    generatedBy: 'FlowStage Showcase Seed',
    updatedAt: now,
  };

  const rawShots: StoryboardShot[] = [
    {
      id: 'shot_01',
      index: 0,
      timestamp: '00:00 - 00:06',
      durationSec: 6,
      purpose: '建立雨夜空间基调与主角专注状态',
      shotSize: 'WS 全景',
      cameraMotion: 'dolly-in',
      lens: '35mm Anamorphic f/2.0',
      transition: 'dissolve',
      productionRoute: 'keyframes_video',
      ingredientIds: ['ing_char_lin', 'ing_loc_study'],
      visualScene: '深夜木质剪辑室全景，落地窗外细雨滑落，城市微光虚化；林深坐在长桌前凝视监视器，右侧钨丝台灯勾勒出温暖轮廓光。',
      spokenVoiceover: '真正的故事，往往诞生在喧嚣退去之后的那几秒留白里。',
      onScreenText: '故事诞生于喧嚣退去后的留白',
      soundEffect: '窗外低沉细雨声与室内安静空气底噪',
      takes: [],
      continuityStatus: 'pending',
    },
    {
      id: 'shot_02',
      index: 1,
      timestamp: '00:06 - 00:12',
      durationSec: 6,
      purpose: '微距细节传递时间质感与触觉温度',
      shotSize: 'ECU 微距',
      cameraMotion: 'pan-right',
      lens: '85mm Macro f/1.8',
      transition: 'cut',
      productionRoute: 'keyframes_video',
      ingredientIds: ['ing_loc_study', 'ing_prop_reel'],
      visualScene: '桌面微距特写：黄铜导片轮缓慢转动，旁边粗陶茶杯升起一丝柔和热气，背景监视器光斑柔和虚化。',
      spokenVoiceover: '当指尖停在时间轴的切点上，光线和呼吸才开始有了重量。',
      onScreenText: '光线与呼吸开始有了重量',
      soundEffect: '轻微胶片齿轮转动与温水热气声',
      takes: [],
      continuityStatus: 'pending',
    },
    {
      id: 'shot_03',
      index: 2,
      timestamp: '00:12 - 00:18',
      durationSec: 6,
      purpose: '抽象视觉节律展现声画轨道的交汇共鸣',
      shotSize: 'MS 中景',
      cameraMotion: 'static',
      lens: 'Motion Vector Canvas',
      transition: 'dissolve',
      productionRoute: 'motion_svg',
      ingredientIds: [],
      visualScene: '深邃夜色画布中，琥珀色与青玉色声波轨道围绕时间圆环精准交汇，浮现电影章节字卡。',
      spokenVoiceover: '每一道声轨与画面的交汇，都是在为情绪寻找最诚实的落点。',
      onScreenText: '声画交汇 · 寻找情绪落点',
      soundEffect: '温暖低频脉冲与弦乐泛音渐起',
      takes: [],
      continuityStatus: 'pending',
    },
    {
      id: 'shot_04',
      index: 3,
      timestamp: '00:18 - 00:24',
      durationSec: 6,
      purpose: '人物近景情绪收束与片尾余韵',
      shotSize: 'MCU 近景',
      cameraMotion: 'dolly-out',
      lens: '50mm Prime f/1.4',
      transition: 'fade-black',
      productionRoute: 'keyframes_video',
      ingredientIds: ['ing_char_lin', 'ing_loc_study'],
      visualScene: '林深近景，窗外雨势渐歇透出微弱晨光，他轻轻按下空格键，嘴角浮现平静释然的微表情。',
      spokenVoiceover: '把复杂交给编排，把直觉留给创作。',
      onScreenText: 'FlowStage · 把直觉留给创作',
      soundEffect: '清脆按键声后融入悠长钢琴尾音',
      takes: [],
      continuityStatus: 'pending',
    },
  ];

  for (const shot of rawShots) {
    const veoFlowPrompt = compileGoogleFlowVeoPrompt(shot, conception, ingredients, '16:9');
    shot.artDirection = {
      prompt: veoFlowPrompt,
      negativePrompt: 'text, watermark, subtitle, logo, collage border, floating limbs, distorted hands, oversaturated neon',
      veoFlowPrompt,
      motionNotes: CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion)?.flowPrompt || '',
      lightingNotes: '右侧 2700K 钨丝暖键光 + 窗外 5600K 冷蓝雨夜环境补光',
    };
    if (shot.productionRoute === 'motion_svg') {
      shot.animationProgram = buildProceduralMotionProgram({
        aspect: '16:9',
        kicker: 'ACT II · RHYTHM & RESONANCE',
        headline: shot.onScreenText,
        subline: shot.spokenVoiceover,
        palette: ['#0d131a', '#d98a3c', '#f3ead8'],
        motif: 'orbital',
        durationSec: shot.durationSec,
      });
    }
  }

  return {
    id,
    title: '雨夜留白 · The Quiet Frame',
    genre: 'narrative_short',
    aspectRatio: '16:9',
    targetDurationSec: 24,
    targetShotSec: 6,
    pacing: 'contemplative',
    premise:
      '一部关于深夜独立剪辑师在雨夜工作室打磨影片节奏的 24 秒电影感短片，展现从静谧观察、微距触感到声画合流的美学过程。',
    screenplay: {
      logline: '雨夜里，一位独立剪辑师在光影与声轨的毫厘之间，寻回创作最本真的呼吸节律。',
      theme: '克制的编排成就自由的创作直觉',
      emotionalArc: '静谧抽离 → 专注凝视 → 内在共鸣 → 笃定释然',
      acts: [
        { act: 'Act I · 开场立意', beatTitle: '雨夜孤灯与凝视', summary: '建立冷暖对比的雨夜剪辑室空间，交代主角沉浸状态。', targetSeconds: 6 },
        { act: 'Act II · 递进展开', beatTitle: '时间触感与声画交汇', summary: '通过黄铜导片轮微距与声波几何韵律将情绪推向内核。', targetSeconds: 12 },
        { act: 'Act III · 收束余韵', beatTitle: '晨光微露与落点', summary: '雨歇微光中按下播放键，留下克制有力的余韵。', targetSeconds: 6 },
      ],
      fullScript: rawShots.map((s) => s.spokenVoiceover).join('\n'),
      ingredients,
      generatedBy: 'FlowStage Showcase Seed',
      updatedAt: now,
    },
    conception,
    storyboard: rawShots,
    audio: {
      voiceId: 'Aoede',
      voiceStyle: '温暖电影旁白 · 自然舒缓',
      voiceMode: 'continuous',
      voiceVolume: 1.0,
      bgmVolume: 0.26,
      autoDucking: true,
      burnSubtitles: true,
      srtSubtitles: buildSrtFromStoryboardShots(rawShots),
      musicMode: 'procedural',
      musicMood: 'nocturne',
      musicPrompt: 'Minimalist nocturnal piano arpeggios with warm cello sustain, gentle rain ambience, 76 BPM',
    },
    runs: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function ensureSeedProject(): void {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM studio_projects').get() as any)?.c || 0;
  if (count === 0) {
    saveProject(buildShowcaseProject());
  }
  const hasSongEp1 = db.prepare('SELECT id FROM studio_projects WHERE id = ?').get('proj_song_ep1');
  if (!hasSongEp1) {
    saveProject(buildIronSongEpisode1Project());
  }
}

export function listProjects(): Array<{
  id: string;
  title: string;
  seriesId?: string;
  seriesTitle?: string;
  episodeNumber?: number;
  comicStyleMode?: boolean;
  genre: FilmGenre;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  shotCount: number;
  runCount: number;
  updatedAt: string;
}> {
  ensureSeedProject();
  const rows = db.prepare('SELECT payload, updated_at FROM studio_projects ORDER BY updated_at DESC').all() as any[];
  return rows.map((r) => {
    const p = JSON.parse(String(r.payload)) as StudioProject;
    return {
      id: p.id,
      title: p.title,
      seriesId: p.seriesId,
      seriesTitle: p.seriesTitle,
      episodeNumber: p.episodeNumber,
      comicStyleMode: p.comicStyleMode,
      genre: p.genre,
      aspectRatio: p.aspectRatio,
      targetDurationSec: p.targetDurationSec,
      shotCount: p.storyboard.length,
      runCount: p.runs.length,
      updatedAt: p.updatedAt,
    };
  });
}

export async function generateSeasonArcAndMemory(
  projectId: string,
  totalEpisodes = 6,
): Promise<{ project: StudioProject; sourceMode: 'live_ai' | 'local_studio'; model: string }> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');

  const epNum = project.episodeNumber || 1;
  const seriesTitle = project.seriesTitle || project.title.replace(/·\s*第\d+集.*$/, '').trim();
  const existingLedger = project.seriesContinuity?.continuityLedger || [];
  const shotSummary = project.storyboard
    .map((s, i) => `镜${i + 1}(${s.timestamp}): ${s.visualScene} | 台词: ${s.spokenVoiceover}`)
    .join('\n');

  const systemPrompt = `你是顶级网剧/漫剧总编剧兼连续性总监（Showrunner）。请根据当前剧集内容，输出严格的 JSON：
{
  "seasonArc": [
    { "episodeNumber": 1, "title": "集名", "summary": "本集核心冲突与推进（40-80字）", "cliffhanger": "结尾悬念钩子（20-40字）" }
  ],
  "continuityLedger": [
    "已发生的连续性事实（例如：角色伤势、武器/弹药/装备损耗、当前所在地点、人物关系变化、已埋下的伏笔）"
  ]
}
要求：
1. seasonArc 必须生成 ${totalEpisodes} 集，第 ${epNum} 集需忠实反映当前剧集，后续集数层层递进、反转紧凑。
2. continuityLedger 列出 5-8 条硬约束事实，确保写下一集时绝不穿帮。`;

  const userPrompt = `剧名：${seriesTitle}（当前第 ${epNum} 集）
核心设定：${project.premise}
故事梗概：${project.screenplay.logline || project.premise}
角色与核心道具：${project.screenplay.ingredients.map((i) => `${i.name}(${i.kind}): ${i.visualPrompt}`).join('；')}
已有连续性记忆：${existingLedger.join('；') || '无'}
当前分镜剧情：\n${shotSummary}`;

  const aiRes = await invokeTextOrNull('writer_script', systemPrompt, userPrompt, {
    json: true,
    temperature: 0.6,
    maxOutputTokens: 2200,
  });

  const parsed = aiRes
    ? parseJsonResponse<{
        seasonArc?: Array<{ episodeNumber?: number; title?: string; summary?: string; cliffhanger?: string }>;
        continuityLedger?: string[];
      }>(aiRes.text)
    : null;

  const fallbackArc = Array.from({ length: totalEpisodes }, (_, i) => ({
    episodeNumber: i + 1,
    title: i + 1 === epNum ? project.title : `${seriesTitle} · 第${i + 1}集`,
    summary:
      i + 1 === epNum
        ? project.screenplay.logline || project.premise.slice(0, 80)
        : `承接第${i}集结尾悬念，主角团队面对更大规模的危机与阵营博弈，逐步揭开核心秘密。`,
    cliffhanger: `第${i + 1}集结尾出现意外强敌或关键线索反转，引出下一集高潮。`,
  }));

  const fallbackLedger = [
    ...existingLedger,
    `第${epNum}集结束位置与状态：${project.storyboard[project.storyboard.length - 1]?.visualScene?.slice(0, 60) || project.premise.slice(0, 60)}`,
    `核心角色与标志装备已锁定，后续集数必须沿用当前 R2 角色定妆照与固定声线表。`,
  ].slice(0, 10);

  const seasonArc =
    Array.isArray(parsed?.seasonArc) && parsed.seasonArc.length
      ? parsed.seasonArc.map((ep, idx) => ({
          episodeNumber: Number(ep.episodeNumber) || idx + 1,
          title: String(ep.title || `${seriesTitle} · 第${idx + 1}集`),
          summary: String(ep.summary || ''),
          cliffhanger: String(ep.cliffhanger || ''),
        }))
      : project.seriesContinuity?.seasonArc?.length
        ? project.seriesContinuity.seasonArc
        : fallbackArc;

  const continuityLedger =
    Array.isArray(parsed?.continuityLedger) && parsed.continuityLedger.length
      ? parsed.continuityLedger.map((x) => String(x).trim()).filter(Boolean)
      : existingLedger.length
        ? existingLedger
        : fallbackLedger;

  project.seriesTitle = seriesTitle;
  project.episodeNumber = epNum;
  project.seriesContinuity = {
    seasonArc,
    continuityLedger,
    lastEpisodeFinalFrameArtifactId: project.seriesContinuity?.lastEpisodeFinalFrameArtifactId,
    updatedAt: new Date().toISOString(),
  };

  return {
    project: saveProject(project),
    sourceMode: aiRes ? 'live_ai' : 'local_studio',
    model: aiRes?.model || 'flowstage-series-architect-v1',
  };
}

export async function createNextEpisodeInSeries(
  sourceProjectId: string,
  input: { title?: string; premise?: string } = {},
): Promise<StudioProject> {
  const prev = getProject(sourceProjectId);
  if (!prev) throw new Error('PROJECT_NOT_FOUND');

  const now = new Date().toISOString();
  const seriesId = prev.seriesId || `series_${prev.id.slice(0, 12)}`;
  const seriesTitle = prev.seriesTitle || prev.title.replace(/·\s*第\d+集.*$/, '').trim();
  const nextEp = (prev.episodeNumber || 1) + 1;

  // Persist seriesId on Episode 1 if it wasn't part of a series yet
  if (!prev.seriesId) {
    prev.seriesId = seriesId;
    prev.seriesTitle = seriesTitle;
    prev.episodeNumber = 1;
    saveProject(prev);
  }

  const lastShot = prev.storyboard[prev.storyboard.length - 1];
  const recap = `【第${prev.episodeNumber || 1}集前情提要】${prev.screenplay.logline || prev.premise}${
    lastShot?.spokenVoiceover ? ` 上集结尾：「${lastShot.spokenVoiceover}」` : ''
  }`;

  // Extract Episode N's final shot last frame into R2 so Episode N+1 Shot 1 can visually chain from it
  let lastEpisodeFinalFrameArtifactId: string | undefined;
  if (lastShot?.activeTakeArtifactId) {
    const vid = await ensureMediaBytes(lastShot.activeTakeArtifactId);
    if (vid && vid.record.mimeType === 'video/mp4') {
      const png = await extractLastFramePng(vid.bytes);
      if (png) {
        const dims = dimensionsForAspect(prev.aspectRatio);
        const anchorArt = await saveMediaArtifactAndSync({
          projectId: prev.id,
          kind: 'image',
          title: `第${prev.episodeNumber || 1}集片尾接力锚点帧`,
          mimeType: 'image/png',
          bytes: png,
          width: dims.width,
          height: dims.height,
          sourceMode: 'live_ai',
          model: 'ffmpeg-last-frame-relay',
          metadata: { episodeRelayFrom: prev.id, episodeNumber: prev.episodeNumber || 1 },
        });
        lastEpisodeFinalFrameArtifactId = anchorArt.id;
      }
    }
  }

  const plannedNext = prev.seriesContinuity?.seasonArc?.find((e) => e.episodeNumber === nextEp);
  const ledgerLines = prev.seriesContinuity?.continuityLedger || [];
  const nextTitle = (input.title || plannedNext?.title || `${seriesTitle} · 第${nextEp}集`).trim();
  const arcGuidance = plannedNext
    ? `\n【全季大纲第${nextEp}集规划】${plannedNext.summary}（结尾钩子：${plannedNext.cliffhanger}）`
    : '';
  const ledgerGuidance = ledgerLines.length
    ? `\n【连续性记忆硬约束】${ledgerLines.join('；')}`
    : '';

  const nextPremise = (
    input.premise ||
    `${recap}${arcGuidance}${ledgerGuidance}\n本集紧接上集结尾继续展开冲突与反转，保持原班主角定妆照、声线表、武器装备与场景视觉设定一致。`
  ).trim();

  const nextProject: StudioProject = {
    id: `proj_${randomUUID().slice(0, 10)}`,
    title: nextTitle,
    seriesId,
    seriesTitle,
    episodeNumber: nextEp,
    previousEpisodeRecap: recap,
    seriesContinuity: {
      seasonArc: prev.seriesContinuity?.seasonArc || [],
      continuityLedger: ledgerLines.length
        ? [...ledgerLines]
        : [
            `承接第${prev.episodeNumber || 1}集结尾：${lastShot?.visualScene?.slice(0, 80) || prev.screenplay.logline}`,
          ],
      lastEpisodeFinalFrameArtifactId,
      updatedAt: now,
    },
    comicStyleMode: prev.comicStyleMode ?? true,
    genre: prev.genre,
    aspectRatio: prev.aspectRatio,
    targetDurationSec: prev.targetDurationSec,
    targetShotSec: prev.targetShotSec,
    pacing: prev.pacing,
    premise: nextPremise,
    screenplay: {
      logline: '',
      theme: prev.screenplay.theme,
      emotionalArc: '',
      acts: [],
      fullScript: '',
      // Inherit the entire Series Bible (characters, weapons, locations + already-generated R2 portrait artifactIds!)
      ingredients: prev.screenplay.ingredients.map((ing) => ({ ...ing })),
      generatedBy: 'series-inherited',
      updatedAt: now,
    },
    conception: {
      ...prev.conception,
      title: `${nextTitle} · 视听构思`,
      approved: false,
      updatedAt: now,
    },
    storyboard: [],
    audio: {
      ...prev.audio,
      narrationArtifactId: undefined,
      narrationModel: undefined,
      measuredNarrationSec: undefined,
      srtSubtitles: '',
      musicArtifactId: undefined,
      musicModel: undefined,
      measuredMusicSec: undefined,
      dialogueScript: [],
    },
    runs: [],
    createdAt: now,
    updatedAt: now,
  };

  return saveProject(nextProject);
}

export function getProject(id: string): StudioProject | null {
  ensureSeedProject();
  const row = db.prepare('SELECT payload FROM studio_projects WHERE id = ?').get(id) as any;
  return row ? (JSON.parse(String(row.payload)) as StudioProject) : null;
}

export function saveProject(project: StudioProject): StudioProject {
  const normalized = normalizeContiguousStoryboard(project.storyboard);
  const next: StudioProject = {
    ...project,
    storyboard: normalized.shots.map((s, idx) => ({ ...s, index: idx })),
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO studio_projects (id, title, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
  ).run(next.id, next.title, JSON.stringify(next), next.createdAt, next.updatedAt);
  void cloudWriteDoc('projects', next.id, {
    id: next.id,
    title: next.title,
    payload: JSON.stringify(next),
    updatedAt: next.updatedAt,
  });
  return next;
}

export async function hydrateProjectsFromCloud(): Promise<void> {
  const docs = await cloudReadCollection('projects');
  if (!docs.length) return;
  const stmt = db.prepare(
    `INSERT INTO studio_projects (id, title, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
  );
  for (const { data } of docs) {
    if (typeof data.payload === 'string') {
      try {
        const p = JSON.parse(data.payload) as StudioProject;
        if (p?.id && p?.title) {
          let dirty = false;
          const artifacts = listProjectArtifacts(p.id);
          if (artifacts.length > 0 && Array.isArray(p.storyboard)) {
            const artMap = new Map(artifacts.map((a) => [a.id, a]));
            for (let idx = 0; idx < p.storyboard.length; idx++) {
              const shot = p.storyboard[idx];
              // Relink newest persisted video take if missing or unlinked in stale project doc
              const shotVideos = artifacts
                .filter((a) => a.kind === 'video' && a.metadata && Number(a.metadata.shotIndex) === idx)
                .sort((a, b) => {
                  const aLive = a.sourceMode === 'live_ai' || a.sourceMode === 'uploaded' ? 1 : 0;
                  const bLive = b.sourceMode === 'live_ai' || b.sourceMode === 'uploaded' ? 1 : 0;
                  if (aLive !== bLive) return bLive - aLive;
                  return String(b.createdAt).localeCompare(String(a.createdAt));
                });
              const bestVid = shotVideos[0];
              const curArt = shot.activeTakeArtifactId ? artMap.get(shot.activeTakeArtifactId) : null;
              if (
                bestVid &&
                (!curArt ||
                  (curArt.sourceMode === 'local_studio' &&
                    (bestVid.sourceMode === 'live_ai' || bestVid.sourceMode === 'uploaded')) ||
                  (bestVid.sourceMode === curArt.sourceMode && bestVid.createdAt > curArt.createdAt))
              ) {
                shot.activeTakeArtifactId = bestVid.id;
                if (!shot.takes.some((t) => t.artifactId === bestVid.id)) {
                  shot.takes = [
                    {
                      id: `take_r2_${bestVid.id.slice(-8)}`,
                      artifactId: bestVid.id,
                      kind: 'video',
                      route: shot.productionRoute,
                      model: bestVid.model || 'gemini-omni-1.2-flash',
                      sourceMode: bestVid.sourceMode,
                      durationSec: bestVid.durationSec || shot.durationSec,
                      createdAt: bestVid.createdAt,
                    },
                    ...shot.takes,
                  ];
                }
                dirty = true;
              }

              // Relink newest persisted start keyframe if missing or upgrading from local_studio
              const shotKfs = artifacts
                .filter(
                  (a) =>
                    a.kind === 'image' &&
                    a.metadata &&
                    Number(a.metadata.shotIndex) === idx &&
                    a.metadata.slot === 'start',
                )
                .sort((a, b) => {
                  const aLive = a.sourceMode === 'live_ai' || a.sourceMode === 'uploaded' ? 1 : 0;
                  const bLive = b.sourceMode === 'live_ai' || b.sourceMode === 'uploaded' ? 1 : 0;
                  if (aLive !== bLive) return bLive - aLive;
                  return String(b.createdAt).localeCompare(String(a.createdAt));
                });
              const bestKf = shotKfs[0];
              const curKf = shot.startFrameArtifactId ? artMap.get(shot.startFrameArtifactId) : null;
              if (
                bestKf &&
                (!curKf ||
                  (curKf.sourceMode === 'local_studio' &&
                    (bestKf.sourceMode === 'live_ai' || bestKf.sourceMode === 'uploaded')))
              ) {
                shot.startFrameArtifactId = bestKf.id;
                dirty = true;
              }
            }
          }

          stmt.run(
            p.id,
            p.title,
            JSON.stringify(p),
            p.createdAt || new Date().toISOString(),
            p.updatedAt || new Date().toISOString(),
          );
          if (dirty) {
            console.log(`[CloudStore] Reconciled R2 media artifacts onto project ${p.id}; syncing updated project doc to R2.`);
            void cloudWriteDoc('projects', p.id, {
              id: p.id,
              title: p.title,
              payload: JSON.stringify(p),
              createdAt: p.createdAt,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      } catch {
        // Ignore malformed cloud project doc
      }
    }
  }
}

export function createNewProject(input: {
  title?: string;
  premise?: string;
  genre?: FilmGenre;
  aspectRatio?: AspectRatio;
  targetDurationSec?: number;
  targetShotSec?: number;
  pacing?: FilmPacing;
}): StudioProject {
  const now = new Date().toISOString();
  const id = `proj_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const duration = Math.max(12, Math.min(180, Number(input.targetDurationSec) || 24));
  const shotSec = Math.max(4, Math.min(15, Number(input.targetShotSec) || 6));
  const title = (input.title || '未命名电影短片').trim().slice(0, 100);
  const premise =
    (input.premise || '探讨人与自然光影共处的视觉短片，通过细腻的特写与沉稳运镜传递温暖力量。').trim().slice(0, 4000);

  const proj: StudioProject = {
    id,
    title,
    genre: input.genre || 'narrative_short',
    aspectRatio: input.aspectRatio || '16:9',
    targetDurationSec: duration,
    targetShotSec: shotSec,
    pacing: input.pacing || 'balanced',
    premise,
    screenplay: {
      logline: '',
      theme: '',
      emotionalArc: '',
      acts: [
        { act: 'Act I · 开场立意', beatTitle: '建立情境', summary: '', targetSeconds: Math.round(duration * 0.25) },
        { act: 'Act II · 递进展开', beatTitle: '核心展开', summary: '', targetSeconds: Math.round(duration * 0.5) },
        { act: 'Act III · 收束余韵', beatTitle: '情绪落点', summary: '', targetSeconds: duration - Math.round(duration * 0.25) - Math.round(duration * 0.5) },
      ],
      fullScript: '',
      ingredients: [],
      updatedAt: now,
    },
    conception: {
      title,
      narrativeArc: '',
      visualStyle: '电影级自然主义光影，丰富暗部层次与克制构图',
      colorPalette: '深石板灰 #10161d · 暖琥珀 #e08e45 · 青松绿 #4da88d · 柔米白 #f2eadf',
      hexSwatches: ['#10161d', '#e08e45', '#4da88d', '#f2eadf'],
      cameraLanguage: '稳定缓推与中近景结合，突出空间纵深',
      transitionStyle: '同场直切，段落交替采用柔和叠化',
      soundDirection: '自然环境底噪与温润人声口播',
      musicDirection: '温暖器乐铺底，随叙事推进渐强',
      scriptReview: '',
      defaultRoute: 'keyframes_video',
      approved: false,
      updatedAt: now,
    },
    storyboard: [],
    audio: {
      voiceId: 'Charon',
      voiceStyle: '沉稳电影旁白',
      voiceMode: 'multi_cast',
      narrationMixMode: 'balanced',
      videoAudioVolume: 1.0,
      voiceVolume: 1.0,
      bgmVolume: 0.45,
      autoDucking: true,
      burnSubtitles: true,
      musicMode: 'lyria',
      musicMood: 'cinematic',
      musicLengthMode: 'full',
      musicPrompt: 'Cinematic warm chamber strings and gentle piano motif',
    },
    runs: [],
    createdAt: now,
    updatedAt: now,
  };
  return saveProject(proj);
}

// ============================================================================
// STAGE 1: AI SCREENWRITER & GOOGLE FLOW INGREDIENTS GENERATOR
// ============================================================================
export async function runScreenwriterStage(projectId: string): Promise<{
  project: StudioProject;
  sourceMode: 'live_ai' | 'local_studio';
  model: string;
}> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');

  const skills = readCreativeSkills();
  const maxChars = Math.round(project.targetDurationSec * 3.8);
  const sysPrompt = `You are an acclaimed AI-native Film Screenwriter and World-Bible Architect.${creativeGuidance(skills, 'writer')}
Return strictly valid JSON matching:
{
  "logline": "string (1 concise cinematic sentence)",
  "theme": "string",
  "emotionalArc": "string",
  "acts": [
    {"act": "Act I · 开场立意", "beatTitle": "string", "summary": "string", "targetSeconds": number},
    {"act": "Act II · 递进展开", "beatTitle": "string", "summary": "string", "targetSeconds": number},
    {"act": "Act III · 收束余韵", "beatTitle": "string", "summary": "string", "targetSeconds": number}
  ],
  "fullScript": "string (spoken Mandarin narration/dialogue lines separated by newlines, total ~${maxChars} Chinese characters to fit ${project.targetDurationSec}s comfortably)",
  "ingredients": [
    {
      "kind": "character" | "location" | "prop" | "style",
      "name": "string",
      "summary": "string",
      "visualPrompt": "English detailed visual prompt for Nano Banana / Veo reference consistency (IMPORTANT: for any Chinese/East Asian character, explicitly state 'East Asian Chinese man/woman, black hair, authentic Chinese facial features' so the image model never renders a Western face)",
      "continuityRules": "Chinese concrete continuity rules across shots"
    }
  ]
}`;

  const existingIngredients = project.screenplay.ingredients || [];
  const userPrompt = JSON.stringify({
    title: project.title,
    episodeNumber: project.episodeNumber || 1,
    genre: project.genre,
    aspectRatio: project.aspectRatio,
    targetDurationSec: project.targetDurationSec,
    pacing: project.pacing,
    premise: project.premise,
    previousEpisodeRecap: project.previousEpisodeRecap || undefined,
    continuityLedger: project.seriesContinuity?.continuityLedger || undefined,
    inheritedCharactersAndAssets: existingIngredients.map((i) => ({
      name: i.name,
      kind: i.kind,
      summary: i.summary,
      hasLockedPortrait: Boolean(i.artifactId),
    })),
  });

  const live = await invokeTextOrNull('writer_script', sysPrompt, userPrompt, {
    json: true,
    temperature: 0.6,
    maxOutputTokens: 4096,
  });

  const now = new Date().toISOString();
  if (live) {
    const parsed = parseJsonResponse<any>(live.text);
    const normName = (s: string) => s.replace(/\([^)]*\)|（[^）]*）|\s+/g, '').toLowerCase();
    const generatedIngredients: FlowIngredient[] = (Array.isArray(parsed.ingredients) ? parsed.ingredients : [])
      .slice(0, 8)
      .map((item: any, idx: number) => ({
        id: `ing_${idx + 1}_${randomUUID().slice(0, 6)}`,
        kind: ['character', 'location', 'prop', 'style'].includes(item.kind) ? item.kind : 'character',
        name: String(item.name || `设定元素 ${idx + 1}`).slice(0, 60),
        summary: String(item.summary || '').slice(0, 200),
        visualPrompt: String(item.visualPrompt || item.summary || '').slice(0, 800),
        continuityRules: String(item.continuityRules || '保持跨镜头外观与光线方向一致').slice(0, 400),
      }));

    // Preserve all inherited / locked portraits from Episode N-1 (match by normalized name so faces NEVER reset!)
    const mergedIngredients: FlowIngredient[] = existingIngredients
      .filter((old) => Boolean(old.artifactId))
      .map((old) => {
        const match = generatedIngredients.find((g) => {
          const a = normName(old.name);
          const b = normName(g.name);
          return a && b && (a === b || a.includes(b) || b.includes(a));
        });
        return match
          ? {
              ...old,
              summary: match.summary || old.summary,
              continuityRules: match.continuityRules || old.continuityRules,
            }
          : old;
      });

    for (const g of generatedIngredients) {
      const b = normName(g.name);
      const alreadyKept = mergedIngredients.some((m) => {
        const a = normName(m.name);
        return a && b && (a === b || a.includes(b) || b.includes(a));
      });
      if (!alreadyKept && mergedIngredients.length < 8) {
        mergedIngredients.push(g);
      }
    }

    project.screenplay = {
      logline: String(parsed.logline || project.premise).slice(0, 300),
      theme: String(parsed.theme || '光影与真实感知').slice(0, 200),
      emotionalArc: String(parsed.emotionalArc || '沉静建立 → 递进共鸣 → 余韵收束').slice(0, 240),
      acts: [0, 1, 2].map((i) => ({
        act: (['Act I · 开场立意', 'Act II · 递进展开', 'Act III · 收束余韵'] as const)[i],
        beatTitle: String(parsed.acts?.[i]?.beatTitle || `第 ${i + 1} 幕`).slice(0, 80),
        summary: String(parsed.acts?.[i]?.summary || '').slice(0, 400),
        targetSeconds: Number(parsed.acts?.[i]?.targetSeconds) || Math.round(project.targetDurationSec / 3),
      })),
      fullScript: String(parsed.fullScript || project.premise).slice(0, 6000),
      ingredients: mergedIngredients.length ? mergedIngredients : generatedIngredients,
      generatedBy: live.model,
      updatedAt: now,
    };
    return { project: saveProject(project), sourceMode: 'live_ai', model: live.model };
  }

  // Deterministic Local Studio Screenwriter Synthesis
  const quarter = Math.round(project.targetDurationSec * 0.25);
  const half = Math.round(project.targetDurationSec * 0.5);
  const rest = Math.max(4, project.targetDurationSec - quarter - half);
  const cleanPremise = project.premise.replace(/\s+/g, ' ').trim();

  project.screenplay = {
    logline: `围绕「${project.title}」展开的视听叙事：${cleanPremise.slice(0, 90)}`,
    theme: '在克制的光影秩序中呈现具象的生命质感',
    emotionalArc: '静谧引入 → 细节凝视 → 能量交汇 → 从容回响',
    acts: [
      { act: 'Act I · 开场立意', beatTitle: '空间与气息建立', summary: `用富有纵深感的环境光影切入「${project.title}」的核心情境。`, targetSeconds: quarter },
      { act: 'Act II · 递进展开', beatTitle: '微观触感与内在张力', summary: '通过人物动作细节、核心物件特写与节奏变化推进叙事。', targetSeconds: half },
      { act: 'Act III · 收束余韵', beatTitle: '视野延展与主题落点', summary: '镜头呼吸放缓，让核心意象在余音中自然落地。', targetSeconds: rest },
    ],
    fullScript: [
      `每一个值得被记住的瞬间，都始于一次安静的凝视。`,
      `${cleanPremise.slice(0, 48)}。`,
      `当光影掠过真实的纹理，时间便有了可以被感知的形状。`,
      `让视线慢下来，去听见画面背后的回响。`,
    ].join('\n'),
    ingredients: [
      {
        id: `ing_char_${randomUUID().slice(0, 6)}`,
        kind: 'character',
        name: '叙事主角 · 观察者',
        summary: '神情专注自然的青年创作者，衣着简约有质感',
        visualPrompt: 'Cinematic portrait of a thoughtful East Asian creator in charcoal linen jacket, warm key light, shallow depth of field, 35mm film grain',
        continuityRules: '保持深灰亚麻外套与自然柔和侧逆光，动作克制真实',
      },
      {
        id: `ing_loc_${randomUUID().slice(0, 6)}`,
        kind: 'location',
        name: '核心叙事空间 · 光影工坊',
        summary: '自然天光与暖色灯具交织的木石质感空间',
        visualPrompt: 'Architectural studio space with warm timber desk, diffused window daylight meeting tungsten accent lamp, atmospheric depth',
        continuityRules: '主光源始终来自画面右侧窗户/台灯，保持空间冷暖色温平衡',
      },
      {
        id: `ing_prop_${randomUUID().slice(0, 6)}`,
        kind: 'prop',
        name: '核心母题物件',
        summary: '承载时间与记忆的金属与玻璃质感器物',
        visualPrompt: 'Macro shot of brushed brass and optical glass instrument resting on dark walnut surface, warm specular highlights',
        continuityRules: '微距镜头保持浅景深与琥珀色高光反射',
      },
    ],
    generatedBy: 'flowstage-local-writer-v1',
    updatedAt: now,
  };

  return { project: saveProject(project), sourceMode: 'local_studio', model: 'flowstage-local-writer-v1' };
}

export async function generateIngredientReferenceImage(
  projectId: string,
  ingredientId: string,
): Promise<{ project: StudioProject; artifactId: string; sourceMode: 'live_ai' | 'local_studio'; model: string }> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const idx = project.screenplay.ingredients.findIndex((i) => i.id === ingredientId);
  if (idx < 0) throw new Error('INGREDIENT_NOT_FOUND');
  const ing = project.screenplay.ingredients[idx];

  const isChineseCharacter =
    ing.kind === 'character' &&
    /[\u4e00-\u9fff]/.test(`${project.title} ${ing.name} ${ing.summary}`) &&
    !/east asian|chinese|asian|japanese|korean|caucasian|european|african/i.test(ing.visualPrompt);
  const ethnicityAnchor = isChineseCharacter
    ? 'Authentic East Asian Chinese person, natural Chinese facial features, black hair, '
    : '';
  const prompt = `Google Flow Reference Ingredient Sheet (${ing.kind}): ${ethnicityAnchor}${ing.visualPrompt}. Continuity anchor: ${ing.continuityRules}. Full-bleed cinematic photography, neutral clean composition, no text, no labels, no watermark.`;
  const result = await invokeImageGeneration({
    prompt,
    aspectRatio: project.aspectRatio,
    fallbackMeta: {
      kind: ing.kind,
      title: `${ing.kind.toUpperCase()} · ${ing.name}`,
      subtitle: `${ing.summary} | ${ing.continuityRules}`,
      paletteHex: project.conception.hexSwatches,
      seedIndex: idx,
    },
  });

  const dims = dimensionsForAspect(project.aspectRatio);
  const artifact = await saveMediaArtifactAndSync({
    projectId,
    kind: 'image',
    title: `Ingredient 设定图 · ${ing.name}`,
    mimeType: result.mimeType,
    bytes: result.bytes,
    width: dims.width,
    height: dims.height,
    sourceMode: result.sourceMode,
    model: result.model,
    metadata: { ingredientId: ing.id, ingredientKind: ing.kind },
  });

  project.screenplay.ingredients[idx] = { ...ing, artifactId: artifact.id };
  return {
    project: saveProject(project),
    artifactId: artifact.id,
    sourceMode: result.sourceMode,
    model: result.model,
  };
}

export async function generateAllIngredientArtifacts(projectId: string): Promise<{
  project: StudioProject;
  generatedCount: number;
  skippedCount: number;
}> {
  let project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  let generatedCount = 0;
  let skippedCount = 0;

  for (const ing of project.screenplay.ingredients) {
    if (ing.artifactId) {
      const existing = await ensureMediaBytes(ing.artifactId);
      if (existing && existing.record.sourceMode !== 'local_studio') {
        skippedCount++;
        continue;
      }
    }
    const res = await generateIngredientReferenceImage(projectId, ing.id);
    project = res.project;
    generatedCount++;
  }

  return { project: getProject(projectId)!, generatedCount, skippedCount };
}

// ============================================================================
// STAGE 2: AI DIRECTOR CONCEPTION & STORYBOARD BREAKDOWN
// ============================================================================
export async function runDirectorConceptionStage(projectId: string): Promise<{
  project: StudioProject;
  sourceMode: 'live_ai' | 'local_studio';
  model: string;
}> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const skills = readCreativeSkills();

  const sysPrompt = `You are a Feature Film Director designing the holistic audiovisual conception before shot breakdown.${creativeGuidance(skills, 'director')}
Return strictly valid JSON:
{
  "title": "string",
  "narrativeArc": "string",
  "visualStyle": "string",
  "colorPalette": "string describing palette with hex codes",
  "hexSwatches": ["#hex1", "#hex2", "#hex3", "#hex4"],
  "cameraLanguage": "string",
  "transitionStyle": "string",
  "soundDirection": "string",
  "musicDirection": "string",
  "scriptReview": "string (structured review covering 叙事逻辑 / 时长节奏 / 连续性核查)",
  "defaultRoute": "veo_video" | "keyframes_video" | "motion_svg"
}`;

  const live = await invokeTextOrNull(
    'director_conception',
    sysPrompt,
    JSON.stringify({
      title: project.title,
      genre: project.genre,
      aspectRatio: project.aspectRatio,
      targetDurationSec: project.targetDurationSec,
      screenplay: project.screenplay,
    }),
    { json: true, temperature: 0.45, maxOutputTokens: 3000 },
  );

  const now = new Date().toISOString();
  if (live) {
    const p = parseJsonResponse<any>(live.text);
    const swatches = Array.isArray(p.hexSwatches)
      ? p.hexSwatches.filter((s: any) => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s)).slice(0, 5)
      : [];
    project.conception = {
      title: String(p.title || project.title).slice(0, 120),
      narrativeArc: String(p.narrativeArc || project.screenplay.emotionalArc).slice(0, 600),
      visualStyle: String(p.visualStyle || project.conception.visualStyle).slice(0, 600),
      colorPalette: String(p.colorPalette || project.conception.colorPalette).slice(0, 400),
      hexSwatches: swatches.length >= 3 ? swatches : ['#0d131a', '#d98a3c', '#58b79c', '#f3ead8'],
      cameraLanguage: String(p.cameraLanguage || project.conception.cameraLanguage).slice(0, 500),
      transitionStyle: String(p.transitionStyle || project.conception.transitionStyle).slice(0, 400),
      soundDirection: String(p.soundDirection || project.conception.soundDirection).slice(0, 400),
      musicDirection: String(p.musicDirection || project.conception.musicDirection).slice(0, 400),
      scriptReview: String(p.scriptReview || '').slice(0, 1500),
      defaultRoute: ['veo_video', 'keyframes_video', 'motion_svg'].includes(p.defaultRoute)
        ? p.defaultRoute
        : 'keyframes_video',
      approved: true,
      generatedBy: live.model,
      updatedAt: now,
    };
    return { project: saveProject(project), sourceMode: 'live_ai', model: live.model };
  }

  project.conception = {
    ...project.conception,
    narrativeArc: project.screenplay.emotionalArc || '静谧建立 → 细节推进 → 声画合流 → 余韵收束',
    visualStyle: '35mm 变形宽银幕电影摄影，冷暖双色温立体布光，前景遮挡营造空间纵深',
    colorPalette: '深曜石蓝 #0d131a · 钨丝琥珀 #d98a3c · 雨雾青松 #58b79c · 暖象牙白 #f3ead8',
    hexSwatches: ['#0d131a', '#d98a3c', '#58b79c', '#f3ead8'],
    cameraLanguage: '全景稳定缓推建立空间，中段交替微距横移与动态矢量图形，尾声缓慢拉远留白',
    transitionStyle: '同场景动作直切，跨情绪段落使用 0.5 秒柔和叠化，片尾淡黑收束',
    soundDirection: '克制自然的环境声场铺底，人声留出句间呼吸停顿',
    musicDirection: '温暖弦乐长音与极简钢琴主题动机，人声进入时自动闪避压低',
    scriptReview: `叙事逻辑：三幕结构完整，核心意象围绕「${project.title}」层层递进。\n时长节奏：目标总长 ${project.targetDurationSec} 秒，建议拆分为 ${Math.max(3, Math.round(project.targetDurationSec / project.targetShotSec))} 个镜头。\n连续性核查：已提取 ${project.screenplay.ingredients.length} 项 Flow Ingredients 锚点，将在拆镜时自动绑定。`,
    approved: true,
    generatedBy: 'flowstage-local-director-v1',
    updatedAt: now,
  };
  return { project: saveProject(project), sourceMode: 'local_studio', model: 'flowstage-local-director-v1' };
}

export async function runDirectorStoryboardStage(projectId: string): Promise<{
  project: StudioProject;
  sourceMode: 'live_ai' | 'local_studio';
  model: string;
}> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const skills = readCreativeSkills();
  const shotCount = Math.max(3, Math.min(16, Math.round(project.targetDurationSec / Math.max(4, project.targetShotSec))));

  const sysPrompt = `You are a Film Director breaking a confirmed screenplay & conception into ${shotCount} contiguous shots.${creativeGuidance(skills, 'director')}
Allowed shotSize: ${JSON.stringify(SHOT_SIZES)}
Allowed cameraMotion: ${JSON.stringify(CAMERA_CONTROLS.map((c) => c.id))}
Allowed transition: ["cut","dissolve","fade-black","j-cut","l-cut"]
Allowed productionRoute: ["veo_video","keyframes_video","motion_svg"]
Available ingredientIds: ${JSON.stringify(project.screenplay.ingredients.map((i) => ({ id: i.id, name: i.name, kind: i.kind })))}
IMPORTANT RULES:
1. visualScene must describe ONLY physical camera-visible subjects, lighting, framing and motion — NEVER include subtitles or typography instructions in visualScene.
2. STRICT LIP-SYNC & SPOKEN BUDGET RULE: Natural Mandarin cinema speech is ~3.3 characters/second. For ANY on-camera speaking shot (5-6s), spokenVoiceover MUST be strictly 12–20 Chinese characters (max 22 chars) so the character finishes speaking naturally inside the 6s AI video clip with native lip-sync and ZERO slow-motion stretching! NEVER cram 35-45 characters into a single 5-6s shot — split long monologues across 2 consecutive shots (e.g., Shot A speaking close-up 16 chars -> Shot B reaction/over-the-shoulder/wide shot 16 chars with sceneContinuity="continue_prev").
3. For shots in the same physical scene/time immediately following the previous shot, set sceneContinuity="continue_prev" (so FlowStage auto-chains the previous shot's final frame!). Only set "new_scene" on Shot 1 or when changing location/time.
4. Whenever 2+ characters appear in the same shot, fill characterBlocking with clear left/right/foreground placement and 180-degree eye-line direction (e.g., "前景左：林默（侧身朝右）｜中景右：周铁山（正面微惊）").
Return strictly valid JSON:
{
  "shots": [
    {
      "durationSec": number,
      "purpose": "string",
      "shotSize": "string from allowed list",
      "cameraMotion": "string from allowed list",
      "lens": "string e.g. 35mm Anamorphic f/2.0",
      "transition": "string from allowed list",
      "productionRoute": "veo_video" | "keyframes_video" | "motion_svg",
      "ingredientIds": ["id1"],
      "sceneContinuity": "continue_prev" | "new_scene",
      "characterBlocking": "string (optional spatial blocking for multi-character shots)",
      "visualScene": "string",
      "spokenVoiceover": "string (12-20 Chinese chars for 5-6s speaking shots, or empty for silent atmospheric shots)",
      "onScreenText": "string (<= 20 chars)",
      "soundEffect": "string"
    }
  ]
}`;

  const live = await invokeTextOrNull(
    'director_storyboard',
    sysPrompt,
    JSON.stringify({
      aspectRatio: project.aspectRatio,
      targetDurationSec: project.targetDurationSec,
      shotCount,
      screenplay: project.screenplay,
      conception: project.conception,
    }),
    { json: true, temperature: 0.5, maxOutputTokens: 6000 },
  );

  let builtShots: StoryboardShot[] = [];

  if (live) {
    const parsed = parseJsonResponse<any>(live.text);
    const rawList = Array.isArray(parsed.shots) && parsed.shots.length ? parsed.shots : [];
    let cursor = 0;
    builtShots = rawList.slice(0, 20).map((s: any, idx: number) => {
      const dur = Math.max(3, Math.min(20, Math.round(Number(s.durationSec) || project.targetShotSec)));
      const ts = `${formatTimecode(cursor)} - ${formatTimecode(cursor + dur)}`;
      cursor += dur;
      const validIngIds = Array.isArray(s.ingredientIds)
        ? s.ingredientIds.filter((id: string) => project.screenplay.ingredients.some((ing) => ing.id === id))
        : [];
      const shotSize = SHOT_SIZES.includes(s.shotSize) ? s.shotSize : SHOT_SIZES[idx % SHOT_SIZES.length];
      const cameraMotion: CameraMotionId = CAMERA_CONTROLS.some((c) => c.id === s.cameraMotion)
        ? s.cameraMotion
        : CAMERA_CONTROLS[idx % 4].id;
      const transition: ShotTransition = ['cut', 'dissolve', 'fade-black', 'j-cut', 'l-cut'].includes(s.transition)
        ? s.transition
        : idx === rawList.length - 1
          ? 'fade-black'
          : 'dissolve';
      const route: ProductionRoute = ['veo_video', 'keyframes_video', 'motion_svg'].includes(s.productionRoute)
        ? s.productionRoute
        : project.conception.defaultRoute;
      const sceneContinuity: 'continue_prev' | 'new_scene' =
        idx > 0 && s.sceneContinuity === 'continue_prev' ? 'continue_prev' : 'new_scene';

      const shot: StoryboardShot = {
        id: `shot_${String(idx + 1).padStart(2, '0')}_${randomUUID().slice(0, 5)}`,
        index: idx,
        timestamp: ts,
        durationSec: dur,
        purpose: String(s.purpose || '推进叙事与视觉节奏').slice(0, 200),
        shotSize,
        cameraMotion,
        lens: String(s.lens || '35mm Prime f/1.8').slice(0, 60),
        transition,
        productionRoute: route,
        ingredientIds: validIngIds,
        sceneContinuity,
        characterBlocking: typeof s.characterBlocking === 'string' && s.characterBlocking.trim() ? s.characterBlocking.trim().slice(0, 200) : undefined,
        visualScene: String(s.visualScene || '光影层次丰富的电影画面').slice(0, 600),
        spokenVoiceover: String(s.spokenVoiceover || '').slice(0, 300),
        onScreenText: String(s.onScreenText || s.spokenVoiceover || '').slice(0, 32),
        soundEffect: String(s.soundEffect || '自然空间环境声').slice(0, 140),
        takes: [],
        continuityStatus: 'pending',
      };
      const veoPrompt = compileGoogleFlowVeoPrompt(shot, project.conception, project.screenplay.ingredients, project.aspectRatio);
      shot.artDirection = {
        prompt: veoPrompt,
        negativePrompt: 'text, subtitle, watermark, logo, split screen, poster layout, distorted anatomy',
        veoFlowPrompt: veoPrompt,
        motionNotes: CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion)?.flowPrompt || '',
        lightingNotes: project.conception.colorPalette,
      };
      if (route === 'motion_svg') {
        shot.animationProgram = buildProceduralMotionProgram({
          aspect: project.aspectRatio,
          kicker: `SHOT ${String(idx + 1).padStart(2, '0')}`,
          headline: shot.onScreenText || project.title,
          subline: shot.spokenVoiceover,
          palette: [
            project.conception.hexSwatches[0] || '#0d131a',
            project.conception.hexSwatches[1] || '#d98a3c',
            project.conception.hexSwatches[3] || '#f3ead8',
          ],
          motif: idx % 2 === 0 ? 'orbital' : 'architectural',
          durationSec: dur,
        });
      }
      return shot;
    });
  } else {
    // Deterministic Local Director Shot Breakdown
    const scriptLines = (project.screenplay.fullScript || project.premise)
      .split(/\n+|(?<=[。！？.!?])/)
      .map((l) => l.trim())
      .filter(Boolean);
    const count = Math.max(3, Math.min(8, scriptLines.length || shotCount));
    const perShot = Math.max(4, Math.round(project.targetDurationSec / count));
    const allIngIds = project.screenplay.ingredients.map((i) => i.id);
    const motions: CameraMotionId[] = ['dolly-in', 'pan-right', 'static', 'dolly-out', 'tracking', 'crane-up'];
    const sizes: StoryboardShot['shotSize'][] = ['WS 全景', 'ECU 微距', 'MS 中景', 'MCU 近景', 'CU 特写', 'WS 全景'];

    let cursor = 0;
    builtShots = Array.from({ length: count }, (_, idx) => {
      const line = scriptLines[idx] || `镜头 ${idx + 1}：展现「${project.title}」的细腻视觉层次。`;
      const route: ProductionRoute = idx === count - 2 && count >= 4 ? 'motion_svg' : project.conception.defaultRoute;
      const ts = `${formatTimecode(cursor)} - ${formatTimecode(cursor + perShot)}`;
      cursor += perShot;
      const shot: StoryboardShot = {
        id: `shot_${String(idx + 1).padStart(2, '0')}_${randomUUID().slice(0, 5)}`,
        index: idx,
        timestamp: ts,
        durationSec: perShot,
        purpose: idx === 0 ? '开场空间建立与视觉钩子' : idx === count - 1 ? '情绪收束与主题留白' : '细节递进与节奏展开',
        shotSize: sizes[idx % sizes.length],
        cameraMotion: motions[idx % motions.length],
        lens: idx % 2 === 1 ? '85mm Macro f/1.8' : '35mm Anamorphic f/2.0',
        transition: idx === count - 1 ? 'fade-black' : idx % 2 === 0 ? 'dissolve' : 'cut',
        productionRoute: route,
        ingredientIds: route === 'motion_svg' ? [] : allIngIds.slice(0, 2),
        visualScene:
          idx === 0
            ? `全景呈现「${project.title}」核心空间，冷暖光影交织，主角处于三分法视觉焦点，环境细节富有层次。`
            : idx === count - 1
              ? `近景捕捉主角从容笃定的神情，背景光线柔和舒展，镜头缓慢拉远留出呼吸感。`
              : `特写捕捉核心器物与光影纹理的微妙动态，浅景深虚化背景，强化真实触感。`,
        spokenVoiceover: line,
        onScreenText: line.replace(/[。！？，、,.!?]/g, ' ').trim().slice(0, 20),
        soundEffect: idx === 0 ? '空间环境底噪渐入' : '细腻动作质感音与环境泛音',
        takes: [],
        continuityStatus: 'pending',
      };
      const veoPrompt = compileGoogleFlowVeoPrompt(shot, project.conception, project.screenplay.ingredients, project.aspectRatio);
      shot.artDirection = {
        prompt: veoPrompt,
        negativePrompt: 'text, subtitle, watermark, logo, poster frame, distorted hands',
        veoFlowPrompt: veoPrompt,
        motionNotes: CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion)?.flowPrompt || '',
        lightingNotes: project.conception.colorPalette,
      };
      if (route === 'motion_svg') {
        shot.animationProgram = buildProceduralMotionProgram({
          aspect: project.aspectRatio,
          kicker: `CHAPTER ${idx + 1}`,
          headline: shot.onScreenText || project.title,
          subline: shot.spokenVoiceover,
          palette: [
            project.conception.hexSwatches[0] || '#0d131a',
            project.conception.hexSwatches[1] || '#d98a3c',
            project.conception.hexSwatches[3] || '#f3ead8',
          ],
          motif: 'orbital',
          durationSec: perShot,
        });
      }
      return shot;
    });
  }

  project.storyboard = builtShots;
  project.audio.srtSubtitles = buildSrtFromStoryboardShots(builtShots);
  return {
    project: saveProject(project),
    sourceMode: live ? 'live_ai' : 'local_studio',
    model: live ? live.model : 'flowstage-local-storyboard-v1',
  };
}

// ============================================================================
// STAGE 3: PRODUCTION FOUNDRY (KEYFRAMES, VEO / MOTION TAKES, BATCH, SOUND)
// ============================================================================
export async function generateShotKeyframe(
  projectId: string,
  shotIndex: number,
  slot: 'start' | 'end' = 'start',
): Promise<{ project: StudioProject; artifactId: string; sourceMode: 'live_ai' | 'local_studio'; model: string }> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const shot = project.storyboard[shotIndex];
  if (!shot) throw new Error('SHOT_NOT_FOUND');

  // Gather visual continuity anchors:
  // 1) Last frame of previous shot (if sceneContinuity === 'continue_prev') or previous episode final frame (for Shot 1)
  // 2) Bound Ingredient character/location portraits for multimodal identity locking
  const refImages: Array<{ bytes: Buffer; mimeType: string }> = [];
  let relayAnchorNote = '';

  if (slot === 'start' && shotIndex > 0 && shot.sceneContinuity === 'continue_prev') {
    const prevShot = project.storyboard[shotIndex - 1];
    if (prevShot?.activeTakeArtifactId) {
      const prevVid = await ensureMediaBytes(prevShot.activeTakeArtifactId);
      if (prevVid && prevVid.record.mimeType === 'video/mp4') {
        const lastPng = await extractLastFramePng(prevVid.bytes);
        if (lastPng) {
          refImages.push({ bytes: lastPng, mimeType: 'image/png' });
          relayAnchorNote =
            `DIRECT CONTINUATION FROM PREVIOUS SHOT'S FINAL FRAME (Reference Image #1): seamlessly preserve the exact lighting temperature, rain/weather, background architecture, character wardrobe, and 180-degree screen direction from Reference Image #1.`;
        }
      }
    } else if (prevShot?.startFrameArtifactId) {
      const prevKf = await ensureMediaBytes(prevShot.startFrameArtifactId);
      if (prevKf && prevKf.record.sourceMode !== 'local_studio') {
        refImages.push({ bytes: prevKf.bytes, mimeType: prevKf.record.mimeType });
        relayAnchorNote =
          `DIRECT CONTINUATION FROM PREVIOUS SHOT (Reference Image #1): preserve exact lighting, setting, and character wardrobe.`;
      }
    }
  } else if (slot === 'start' && shotIndex === 0 && project.seriesContinuity?.lastEpisodeFinalFrameArtifactId) {
    const epAnchor = await ensureMediaBytes(project.seriesContinuity.lastEpisodeFinalFrameArtifactId);
    if (epAnchor) {
      refImages.push({ bytes: epAnchor.bytes, mimeType: epAnchor.record.mimeType });
      relayAnchorNote =
        `DIRECT CONTINUATION FROM PREVIOUS EPISODE'S FINAL FRAME (Reference Image #1): maintain exact character identity, lighting, and location continuity.`;
    }
  }

  for (const ingId of shot.ingredientIds) {
    const ing = project.screenplay.ingredients.find((i) => i.id === ingId);
    if (ing?.artifactId) {
      const media = await ensureMediaBytes(ing.artifactId);
      if (media && media.record.sourceMode !== 'local_studio') {
        refImages.push({ bytes: media.bytes, mimeType: media.record.mimeType });
      }
    }
  }

  const basePrompt =
    shot.artDirection?.prompt ||
    compileGoogleFlowVeoPrompt(shot, project.conception, project.screenplay.ingredients, project.aspectRatio);
  const blockingNote = shot.characterBlocking?.trim()
    ? ` MULTI-CHARACTER SPATIAL BLOCKING (strict left/right/foreground placement): ${shot.characterBlocking.trim()}.`
    : '';
  const framePrompt =
    slot === 'start'
      ? `OPENING KEYFRAME of shot ${shotIndex + 1}: ${relayAnchorNote ? `${relayAnchorNote} ` : ''}${basePrompt}${blockingNote}`
      : `CLOSING KEYFRAME of shot ${shotIndex + 1} (after camera ${shot.cameraMotion} completes): ${basePrompt}${blockingNote}`;

  const generated = await invokeImageGeneration({
    prompt: framePrompt,
    aspectRatio: project.aspectRatio,
    referenceImages: refImages,
    fallbackMeta: {
      kind: 'keyframe',
      title: `SHOT ${String(shotIndex + 1).padStart(2, '0')} · ${slot === 'start' ? '首帧 START' : '尾帧 END'} · ${shot.shotSize}`,
      subtitle: shot.visualScene,
      paletteHex: project.conception.hexSwatches,
      seedIndex: shotIndex * 2 + (slot === 'end' ? 1 : 0),
      comicStyle: Boolean(project.comicStyleMode),
    },
  });

  const dims = dimensionsForAspect(project.aspectRatio);
  const artifact = await saveMediaArtifactAndSync({
    projectId,
    kind: 'image',
    title: `第 ${shotIndex + 1} 镜${slot === 'start' ? '首帧' : '尾帧'}关键帧`,
    mimeType: generated.mimeType,
    bytes: generated.bytes,
    width: dims.width,
    height: dims.height,
    sourceMode: generated.sourceMode,
    model: generated.model,
    metadata: { shotId: shot.id, shotIndex, slot },
  });

  if (slot === 'start') shot.startFrameArtifactId = artifact.id;
  else shot.endFrameArtifactId = artifact.id;

  return {
    project: saveProject(project),
    artifactId: artifact.id,
    sourceMode: generated.sourceMode,
    model: generated.model,
  };
}

export async function generateShotVideoTake(
  projectId: string,
  shotIndex: number,
): Promise<{ project: StudioProject; take: ShotTake }> {
  let project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const shot = project.storyboard[shotIndex];
  if (!shot) throw new Error('SHOT_NOT_FOUND');

  const dims = dimensionsForAspect(project.aspectRatio);
  let mp4Bytes: Buffer;
  let usedModel = '';
  let sourceMode: 'live_ai' | 'local_studio' = 'local_studio';

  if (shot.productionRoute === 'motion_svg') {
    // Optionally ask live AI motion_graphics_code model to author custom AnimationProgram JSON AST
    const skills = readCreativeSkills();
    let program: AnimationProgram | undefined = shot.animationProgram;
    const viewBox = project.aspectRatio === '16:9' ? '0 0 1440 810' : '0 0 720 1280';
    const liveCode = await invokeTextOrNull(
      'motion_graphics_code',
      `You author deterministic 24fps SVG AnimationProgram JSON AST (version: 1) with root viewBox "${viewBox}".${creativeGuidance(skills, 'motion')}
Allowed tags: svg,g,rect,circle,ellipse,line,path,polygon,polyline,text,defs,linearGradient,radialGradient,stop,clipPath.
Expr shapes: {"k":"literal","v":number|string}, {"k":"variable","v":"frame"|"frames"|"fps"|"seconds"|"width"|"height"}, {"k":"binary","op":"+|-|*|/","a":Expr,"b":Expr}, {"k":"call","name":"lerp|clamp|ease|sin|cos","args":[...]}.
Return JSON {"program": AnimationProgram}.`,
      JSON.stringify({
        shotIndex,
        durationSec: shot.durationSec,
        headline: shot.onScreenText,
        voiceover: shot.spokenVoiceover,
        visualScene: shot.visualScene,
        palette: project.conception.hexSwatches,
      }),
      { json: true, temperature: 0.35, maxOutputTokens: 6000 },
    ).catch(() => null);

    if (liveCode) {
      try {
        const parsed = parseJsonResponse<any>(liveCode.text);
        program = normalizeProgram(parsed.program || parsed);
        usedModel = liveCode.model;
        sourceMode = 'live_ai';
      } catch {
        // Keep validated procedural program on AST schema violation
      }
    }

    if (!program) {
      program = buildProceduralMotionProgram({
        aspect: project.aspectRatio,
        kicker: `SHOT ${String(shotIndex + 1).padStart(2, '0')} · ${shot.purpose.slice(0, 14)}`,
        headline: shot.onScreenText || project.title,
        subline: shot.spokenVoiceover,
        palette: [
          project.conception.hexSwatches[0] || '#0d131a',
          project.conception.hexSwatches[1] || '#d98a3c',
          project.conception.hexSwatches[3] || '#f3ead8',
        ],
        motif: shotIndex % 2 === 0 ? 'orbital' : 'architectural',
        durationSec: shot.durationSec,
      });
    }
    shot.animationProgram = program;
    mp4Bytes = await renderAnimationProgramToMp4(program, shot.durationSec, 24);
    if (!usedModel) usedModel = 'flowstage-svg-24fps-engine';
  } else if (shot.productionRoute === 'veo_video') {
    const baseVeoPrompt =
      shot.artDirection?.veoFlowPrompt ||
      compileGoogleFlowVeoPrompt(shot, project.conception, project.screenplay.ingredients, project.aspectRatio);
    let veoPrompt = baseVeoPrompt;
    if (!/Native Audio/i.test(veoPrompt)) {
      const rawSpoken = (shot.spokenVoiceover || '').trim();
      const isNarratorOnly = /^【\s*(旁白|解说|画外音|Narrator)\s*】/i.test(rawSpoken);
      const cleanDialogue = rawSpoken.replace(/^【[^】]+】\s*/, '').trim();
      const foleyHint = (shot.soundEffect || '').trim();
      veoPrompt +=
        cleanDialogue && !isNarratorOnly
          ? ` Native Audio & Mandarin Dialogue: The character speaks clearly in natural, expressive Mandarin Chinese with accurate lip-sync and emotional delivery: "${cleanDialogue}". Background foley & sound design: ${foleyHint || 'realistic cinematic environment ambience, footsteps, wind, and atmospheric SFX'}.`
          : ` Native Audio & Cinematic Sound Design: Rich realistic foley and ambient sound (${foleyHint || 'cinematic environment ambience, rain, wind, cloth and motion foley'}); no random chatter.`;
    }
    let startMedia = shot.startFrameArtifactId ? await ensureMediaBytes(shot.startFrameArtifactId) : null;
    if (startMedia && startMedia.record.sourceMode === 'local_studio') {
      // Previously fell back to a local wireframe plate (e.g. during 402/quota); try upgrading to a real AI keyframe first
      const upgraded = await generateShotKeyframe(projectId, shotIndex, 'start').catch(() => null);
      if (upgraded && upgraded.sourceMode !== 'local_studio') {
        project = upgraded.project;
        startMedia = await ensureMediaBytes(upgraded.artifactId);
      } else {
        // Never feed a local wireframe fallback plate into Gemini Omni / Veo 3.1 as a video start frame
        startMedia = null;
      }
    }
    const rawEndMedia = shot.endFrameArtifactId ? await ensureMediaBytes(shot.endFrameArtifactId) : null;
    const endMedia = rawEndMedia && rawEndMedia.record.sourceMode !== 'local_studio' ? rawEndMedia : null;

    const liveVeo = await invokeVeoVideoOrNull({
      prompt: veoPrompt,
      aspectRatio: project.aspectRatio,
      durationSec: shot.durationSec,
      startFrame: startMedia ? { bytes: startMedia.bytes, mimeType: startMedia.record.mimeType } : undefined,
      endFrame: endMedia ? { bytes: endMedia.bytes, mimeType: endMedia.record.mimeType } : undefined,
    });

    if (liveVeo) {
      mp4Bytes = liveVeo.bytes;
      usedModel = liveVeo.model;
      sourceMode = 'live_ai';
    } else {
      // Ensure start keyframe exists and animate with camera motion fallback
      let kfMedia = shot.startFrameArtifactId ? await ensureMediaBytes(shot.startFrameArtifactId) : null;
      if (!kfMedia) {
        const kf = await generateShotKeyframe(projectId, shotIndex, 'start');
        project = kf.project;
        kfMedia = await ensureMediaBytes(project.storyboard[shotIndex].startFrameArtifactId!);
      }
      const activeShot = project.storyboard[shotIndex];
      mp4Bytes = await renderStillKeyframeToMp4({
        imageBytes: kfMedia!.bytes,
        mimeType: kfMedia!.record.mimeType,
        cameraMotion: activeShot.cameraMotion,
        durationSec: activeShot.durationSec,
        aspectRatio: project.aspectRatio,
        comicEffect: activeShot.comicEffect,
        comicOverlayText: activeShot.comicOverlayText || (project.comicStyleMode ? activeShot.onScreenText : undefined),
      });
      usedModel = `flowstage-camera-${activeShot.cameraMotion}${activeShot.comicEffect && activeShot.comicEffect !== 'none' ? `+${activeShot.comicEffect}` : ''} (AI 视频安全审核/超时降级 2.5D)`;
      sourceMode = 'local_studio';
    }
  } else {
    // keyframes_video route: ensure start keyframe exists (using live Nano Banana / Imagen if configured!), then apply controlled FFmpeg cinema camera motion
    let kfMedia = shot.startFrameArtifactId ? await ensureMediaBytes(shot.startFrameArtifactId) : null;
    if (!kfMedia) {
      const kf = await generateShotKeyframe(projectId, shotIndex, 'start');
      project = kf.project;
      sourceMode = kf.sourceMode;
      usedModel = `${kf.model} + ffmpeg-${shot.cameraMotion}${shot.comicEffect && shot.comicEffect !== 'none' ? `+${shot.comicEffect}` : ''}`;
      kfMedia = await ensureMediaBytes(project.storyboard[shotIndex].startFrameArtifactId!);
    } else {
      sourceMode = kfMedia.record.sourceMode === 'live_ai' ? 'live_ai' : 'local_studio';
      usedModel = `${kfMedia.record.model || 'keyframe'} + ffmpeg-${shot.cameraMotion}${shot.comicEffect && shot.comicEffect !== 'none' ? `+${shot.comicEffect}` : ''}`;
    }
    const activeShot = project.storyboard[shotIndex];
    mp4Bytes = await renderStillKeyframeToMp4({
      imageBytes: kfMedia!.bytes,
      mimeType: kfMedia!.record.mimeType,
      cameraMotion: activeShot.cameraMotion,
      durationSec: activeShot.durationSec,
      aspectRatio: project.aspectRatio,
      comicEffect: activeShot.comicEffect,
      comicOverlayText: activeShot.comicOverlayText || (project.comicStyleMode ? activeShot.onScreenText : undefined),
    });
  }

  const refreshed = getProject(projectId)!;
  const targetShot = refreshed.storyboard[shotIndex];
  const takeNum = targetShot.takes.length + 1;

  const artifact = await saveMediaArtifactAndSync({
    projectId,
    kind: 'video',
    title: `第 ${shotIndex + 1} 镜 · Take #${takeNum} (${targetShot.productionRoute})`,
    mimeType: 'video/mp4',
    bytes: mp4Bytes,
    durationSec: targetShot.durationSec,
    width: dims.width,
    height: dims.height,
    sourceMode,
    model: usedModel,
    metadata: { shotId: targetShot.id, shotIndex, route: targetShot.productionRoute, takeNum },
  });

  const take: ShotTake = {
    id: `take_${randomUUID().slice(0, 8)}`,
    artifactId: artifact.id,
    kind: 'video',
    route: targetShot.productionRoute,
    model: usedModel,
    sourceMode,
    durationSec: targetShot.durationSec,
    createdAt: artifact.createdAt,
  };

  targetShot.takes = [take, ...targetShot.takes];
  targetShot.activeTakeArtifactId = artifact.id;
  targetShot.continuityStatus = 'pending';

  return { project: saveProject(refreshed), take };
}

export function getBatchStatus(projectId: string): BatchJobState | null {
  return activeBatches.get(projectId) || null;
}

export async function startBatchProduction(
  projectId: string,
  shotIndices?: number[],
  generateKeyframesFirst = true,
): Promise<BatchJobState> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const existing = activeBatches.get(projectId);
  if (existing && existing.status === 'running') {
    return existing;
  }

  const targets =
    Array.isArray(shotIndices) && shotIndices.length
      ? shotIndices.filter((i) => i >= 0 && i < project.storyboard.length)
      : project.storyboard.map((_, idx) => idx);

  const fmtTime = () => new Date().toISOString().slice(11, 19);
  const job: BatchJobState = {
    id: `batch_${randomUUID().slice(0, 10)}`,
    projectId,
    status: 'running',
    targetShotIndices: targets,
    completedShotIndices: [],
    currentShotIndex: targets[0] ?? null,
    generateKeyframesFirst,
    logs: [
      {
        time: fmtTime(),
        level: 'info',
        message: `批量制片队列已启动，共 ${targets.length} 个目标镜头（${generateKeyframesFirst ? '先首帧后动态视频' : '直接渲染视频'}）。`,
      },
    ],
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  activeBatches.set(projectId, job);

  const pushLog = (level: 'info' | 'warn' | 'error' | 'ok', message: string) => {
    const cur = activeBatches.get(projectId);
    if (!cur || cur.id !== job.id) return;
    cur.logs = [...(cur.logs || []), { time: fmtTime(), level, message }].slice(-40);
    cur.updatedAt = new Date().toISOString();
  };

  // Execute sequentially with checkpointing so every finished shot is persisted immediately
  (async () => {
    try {
      for (const idx of targets) {
        const cur = activeBatches.get(projectId);
        if (!cur || cur.id !== job.id || cur.status !== 'running') return;
        cur.currentShotIndex = idx;
        cur.updatedAt = new Date().toISOString();

        const latestProj = getProject(projectId);
        const shot = latestProj?.storyboard[idx];
        if (!shot) continue;

        try {
          const isFullBatch = !(shotIndices && shotIndices.length > 0);
          if (isFullBatch && shot.activeTakeArtifactId) {
            const existingTake = await ensureMediaBytes(shot.activeTakeArtifactId);
            if (existingTake && existingTake.record.sourceMode === 'live_ai') {
              pushLog(
                'ok',
                `第 ${idx + 1} 镜已有云端 AI 视频（${existingTake.record.model || 'live_ai'}），自动保留跳过（如需重拍请点击单镜重生成）。`,
              );
              cur.completedShotIndices.push(idx);
              cur.updatedAt = new Date().toISOString();
              continue;
            }
          }
          const hasReadableKeyframe = shot.startFrameArtifactId
            ? Boolean(await ensureMediaBytes(shot.startFrameArtifactId))
            : false;
          if (generateKeyframesFirst && shot.productionRoute !== 'motion_svg' && !hasReadableKeyframe) {
            pushLog('info', `第 ${idx + 1} 镜：正在生成首帧参考图…`);
            const kf = await generateShotKeyframe(projectId, idx, 'start');
            pushLog(
              kf.sourceMode === 'live_ai' ? 'ok' : 'warn',
              `第 ${idx + 1} 镜首帧完成（引擎：${kf.model}${kf.sourceMode === 'local_studio' ? ' · 已平滑降级本地图板' : ''}）。`,
            );
          }
          pushLog('info', `第 ${idx + 1} 镜：正在渲染动态视频 Take (.mp4)…`);
          const takeRes = await generateShotVideoTake(projectId, idx);
          pushLog(
            'ok',
            `第 ${idx + 1} 镜动态视频已完成并归档（引擎：${takeRes.take.model}，时长 ${takeRes.take.durationSec}s）。`,
          );
          cur.completedShotIndices.push(idx);
          cur.updatedAt = new Date().toISOString();
        } catch (shotErr) {
          const msg = shotErr instanceof Error ? shotErr.message : 'SHOT_FAILED';
          pushLog('warn', `第 ${idx + 1} 镜生成受阻已跳过（可修改提示词后单独重跑）：${msg.slice(0, 160)}`);
        }
      }
      const fin = activeBatches.get(projectId);
      if (fin && fin.id === job.id) {
        fin.status = 'completed';
        fin.currentShotIndex = null;
        pushLog('ok', `全部 ${targets.length} 个镜头批量制作完成！可前往「04 · 合成精剪」导出成片母版。`);
      }
    } catch (err) {
      const fin = activeBatches.get(projectId);
      if (fin && fin.id === job.id) {
        const errMsg = err instanceof Error ? err.message : 'BATCH_FAILED';
        fin.status = 'failed';
        fin.error = errMsg;
        pushLog('error', `批量制片中断：${errMsg.slice(0, 240)}`);
      }
    }
  })();

  return job;
}

export async function generateProjectNarration(
  projectId: string,
  autoFitTimeline = false,
): Promise<{ project: StudioProject; artifactId: string; durationSec: number; sourceMode: 'live_ai' | 'local_studio' }> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');

  let bytes: Buffer;
  let durationSec: number;
  let srt: string;
  let model: string;
  let sourceMode: 'live_ai' | 'local_studio';

  const hasShotDialogueTurns = project.storyboard.some((s) => Array.isArray(s.dialogueTurns) && s.dialogueTurns.some((t) => t.text?.trim()));
  const voiceCastMap = project.audio.voiceCast || {};

  const parsedMultiCast =
    !hasShotDialogueTurns && project.audio.voiceMode === 'multi_cast'
      ? project.audio.dialogueScript && project.audio.dialogueScript.length > 0
        ? project.audio.dialogueScript
        : parseDialogueScriptText(
            project.screenplay.fullScript || project.storyboard.map((s) => s.spokenVoiceover).join('\n'),
            project.audio.voiceCast,
          )
      : [];

  if (hasShotDialogueTurns) {
    const slots = project.storyboard.map((s) => {
      const explicitTurns = (s.dialogueTurns || [])
        .filter((t) => t.text?.trim())
        .map((t) => ({
          speaker: t.speaker || '旁白',
          voiceId: t.voiceId || voiceCastMap[t.speaker] || project.audio.voiceId || 'Charon',
          text: t.text.trim(),
        }));
      if (explicitTurns.length > 0) {
        return { durationSec: s.durationSec || 6, turns: explicitTurns };
      }
      const raw = (s.spokenVoiceover || '').trim();
      if (!raw) return { durationSec: s.durationSec || 6, turns: [] };
      const parsed = parseDialogueScriptText(raw, voiceCastMap);
      return {
        durationSec: s.durationSec || 6,
        turns: parsed.map((p) => ({
          speaker: p.speaker,
          voiceId: p.voiceId || project.audio.voiceId || 'Charon',
          text: p.text,
        })),
      };
    });
    const multi = await synthesizeShotAlignedMultiCast(slots);
    bytes = multi.bytes;
    durationSec = multi.durationSec;
    srt = multi.srt;
    model = multi.model;
    sourceMode = multi.sourceMode;
  } else if (parsedMultiCast.length > 0) {
    const shotDurations = project.storyboard.map((s) => s.durationSec || 6);
    const multi = await synthesizeMultiCastNarration(parsedMultiCast, shotDurations);
    bytes = multi.bytes;
    durationSec = multi.durationSec;
    srt = multi.srt;
    model = multi.model;
    sourceMode = multi.sourceMode;
  } else {
    const fullText = project.storyboard
      .map((s) => s.spokenVoiceover?.trim())
      .filter(Boolean)
      .join(' ');

    const liveTts = fullText
      ? await invokeTtsOrNull({ text: fullText, voiceId: project.audio.voiceId })
      : null;

    if (liveTts) {
      bytes = liveTts.bytes;
      durationSec = liveTts.durationSec;
      srt = liveTts.srt;
      model = liveTts.model;
      sourceMode = 'live_ai';
    } else {
      const guide = await synthesizeGuideNarrationMp3(project.storyboard);
      bytes = guide.bytes;
      durationSec = guide.durationSec;
      srt = guide.srt;
      model = 'flowstage-guide-narration-v1';
      sourceMode = 'local_studio';
    }
  }

  const artifact = await saveMediaArtifactAndSync({
    projectId,
    kind: 'audio',
    title: `整片连续旁白 (${project.audio.voiceId} · ${Math.round(durationSec)}s)`,
    mimeType: 'audio/mpeg',
    bytes,
    durationSec,
    sourceMode,
    model,
  });

  project.audio.narrationArtifactId = artifact.id;
  project.audio.narrationSourceMode = sourceMode;
  project.audio.narrationModel = model;
  project.audio.measuredNarrationSec = durationSec;
  project.audio.srtSubtitles = srt;

  const currentPlannedSec = project.storyboard.reduce((a, s) => a + (s.durationSec || 5), 0);
  if ((autoFitTimeline || durationSec > currentPlannedSec + 0.5) && sourceMode === 'live_ai' && project.storyboard.length > 0) {
    // Proportionally align shot durations to spoken character count over measured TTS duration so narration never cuts off
    const weights = project.storyboard.map((s) => Math.max(4, Array.from(s.spokenVoiceover || '').length));
    const sumW = weights.reduce((a, b) => a + b, 0);
    const totalTarget = Math.max(currentPlannedSec, Math.ceil(durationSec + 1));
    project.storyboard = project.storyboard.map((s, i) => ({
      ...s,
      durationSec: Math.max(3, Math.round((totalTarget * weights[i]) / sumW)),
    }));
  }

  return {
    project: saveProject(project),
    artifactId: artifact.id,
    durationSec,
    sourceMode,
  };
}

export async function generateProjectScore(projectId: string): Promise<{
  project: StudioProject;
  artifactId: string;
  durationSec: number;
  lyrics?: string;
  sourceMode: 'live_ai' | 'local_studio';
}> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');

  const totalSec = Math.max(10, project.storyboard.reduce((acc, s) => acc + s.durationSec, 0) || project.targetDurationSec);
  const vocalMode = project.audio.musicVocalMode || 'instrumental';
  const styleId = project.audio.musicStyleId || 'cinematic';
  const energy = project.audio.musicEnergy || 'slow';
  const lengthMode = project.audio.musicLengthMode || 'clip';

  const theme = [
    project.title,
    project.screenplay.logline,
    project.conception.visualStyle,
    project.conception.musicDirection,
    project.audio.musicPrompt,
  ]
    .filter(Boolean)
    .join('；')
    .slice(0, 500);

  const compiledPrompt = buildLyriaMusicPrompt({
    vocalMode,
    styleId,
    energy,
    theme,
    lengthMode,
    targetSeconds: totalSec,
  });

  const res = await invokeMusicGeneration({
    prompt: compiledPrompt,
    mood: project.audio.musicMood,
    durationSec: totalSec,
    lengthMode,
    preferProcedural: project.audio.musicMode === 'procedural',
  });

  const artifact = await saveMediaArtifactAndSync({
    projectId,
    kind: 'audio',
    title: `原创${vocalMode === 'song' ? '中文歌曲' : '电影配乐'} (${styleId} · ${res.durationSec}s)`,
    mimeType: 'audio/mpeg',
    bytes: res.bytes,
    durationSec: res.durationSec,
    sourceMode: res.sourceMode,
    model: res.model,
    metadata: { vocalMode, styleId, energy, lengthMode, lyrics: res.lyrics },
  });

  project.audio.musicArtifactId = artifact.id;
  project.audio.musicSourceMode = res.sourceMode;
  project.audio.musicModel = res.model;
  project.audio.measuredMusicSec = res.durationSec;
  project.audio.musicLyrics = res.lyrics;

  return {
    project: saveProject(project),
    artifactId: artifact.id,
    durationSec: res.durationSec,
    lyrics: res.lyrics,
    sourceMode: res.sourceMode,
  };
}

export function buildGoogleFlowScenebuilderPackage(projectId: string) {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');

  return {
    schema: 'flowstage.google-flow.scenebuilder.v1',
    exportedAt: new Date().toISOString(),
    targetTool: 'Google Flow (flow.google.com) / Veo 3.1 Scenebuilder',
    film: {
      title: project.title,
      aspectRatio: project.aspectRatio,
      totalDurationSec: project.storyboard.reduce((a, s) => a + s.durationSec, 0),
      logline: project.screenplay.logline,
      colorPalette: project.conception.colorPalette,
      hexSwatches: project.conception.hexSwatches,
    },
    ingredients: project.screenplay.ingredients.map((ing) => ({
      id: ing.id,
      kind: ing.kind,
      name: ing.name,
      nanoBananaPrompt: ing.visualPrompt,
      continuityRules: ing.continuityRules,
      referenceMediaUrl: ing.artifactId ? `/api/media/${ing.artifactId}` : null,
    })),
    scenebuilderShots: project.storyboard.map((shot, i) => ({
      shotNumber: i + 1,
      timecode: shot.timestamp,
      durationSec: shot.durationSec,
      extendBeyond8s: shot.durationSec > 8,
      shotSize: shot.shotSize,
      cameraControl: shot.cameraMotion,
      transitionToNext: shot.transition,
      ingredientRefs: shot.ingredientIds,
      veo31Prompt:
        shot.artDirection?.veoFlowPrompt ||
        compileGoogleFlowVeoPrompt(shot, project.conception, project.screenplay.ingredients, project.aspectRatio),
      negativePrompt: shot.artDirection?.negativePrompt || 'text, watermark, subtitles, border',
      spokenDialogueOrVO: shot.spokenVoiceover,
      onScreenTypography: shot.onScreenText,
      startKeyframeUrl: shot.startFrameArtifactId ? `/api/media/${shot.startFrameArtifactId}` : null,
      endKeyframeUrl: shot.endFrameArtifactId ? `/api/media/${shot.endFrameArtifactId}` : null,
      activeTakeUrl: shot.activeTakeArtifactId ? `/api/media/${shot.activeTakeArtifactId}` : null,
    })),
  };
}

// ============================================================================
// STAGE 4: MULTI-TRACK NLE COMPOSITOR & IMMUTABLE VIDEO RUN MANIFEST
// ============================================================================
export async function composeProjectMasterVideo(
  projectId: string,
  options: { highQuality?: boolean; autoPrepareMissing?: boolean } = {},
): Promise<{ project: StudioProject; manifest: VideoRunManifest }> {
  let project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  if (!project.storyboard.length) throw new Error('STORYBOARD_EMPTY');

  // Restore from cloud or auto-produce missing shot visuals, score, and narration
  if (options.autoPrepareMissing !== false) {
    const missingShotIndices: number[] = [];
    for (let i = 0; i < project.storyboard.length; i++) {
      const s = project.storyboard[i];
      const existingId = s.activeTakeArtifactId || s.startFrameArtifactId;
      const readable = existingId ? Boolean(await ensureMediaBytes(existingId)) : false;
      if (!existingId || !readable) {
        if (!readable && existingId) {
          s.activeTakeArtifactId = undefined;
          s.startFrameArtifactId = undefined;
        }
        missingShotIndices.push(i);
      }
    }

    if (missingShotIndices.length > 1) {
      saveProject(project);
      const listStr = missingShotIndices.map((i) => `第 ${i + 1} 镜`).join('、');
      throw new Error(
        `以下镜头尚未生成或为升级前的临时缓存素材（${listStr}）。为避免单次合成等待超时，请先在「03 · 导演工坊」点击【一键批量生产（后台队列）】生成分镜素材（新素材现已开启 Firestore 云端永久存储，重启发版不再丢失），完成后再回来一键合成成片！`,
      );
    }

    if (missingShotIndices.length === 1) {
      saveProject(project);
      const res = await generateShotVideoTake(projectId, missingShotIndices[0]);
      project = res.project;
    }

    if (!project.audio.musicArtifactId || !(await ensureMediaBytes(project.audio.musicArtifactId))) {
      const m = await generateProjectScore(projectId);
      project = m.project;
    }
    if (
      project.audio.narrationMixMode !== 'video_first' &&
      (!project.audio.narrationArtifactId || !(await ensureMediaBytes(project.audio.narrationArtifactId)))
    ) {
      const n = await generateProjectNarration(projectId, false);
      project = n.project;
    }
  }

  project = getProject(projectId)!;

  const materials: Array<{ bytes: Buffer; mimeType: string; artifactId: string }> = [];
  for (let i = 0; i < project.storyboard.length; i++) {
    const shot = project.storyboard[i];
    const mediaId = shot.activeTakeArtifactId || shot.startFrameArtifactId;
    if (!mediaId) throw new Error(`SHOT_MEDIA_MISSING:${i + 1}`);
    const media = await ensureMediaBytes(mediaId);
    if (!media) throw new Error(`SHOT_ARTIFACT_UNREADABLE:${i + 1}`);
    materials.push({ bytes: media.bytes, mimeType: media.record.mimeType, artifactId: mediaId });
  }

  const narrationMedia = project.audio.narrationArtifactId ? await ensureMediaBytes(project.audio.narrationArtifactId) : null;
  const bgmMedia = project.audio.musicArtifactId ? await ensureMediaBytes(project.audio.musicArtifactId) : null;

  // Never chop off active narration or subtitles: if measured narration is longer than the storyboard,
  // automatically extend shot durations proportionally so the entire spoken script finishes cleanly!
  const mixMode = project.audio.narrationMixMode || 'balanced';
  const measuredNarrationDur = Number(project.audio.measuredNarrationSec || narrationMedia?.record.durationSec || 0);
  const currentVideoTotal = project.storyboard.reduce((a, s) => a + (s.durationSec || 5), 0);
  let shotsForRender = project.storyboard;
  if (mixMode !== 'video_first' && narrationMedia && measuredNarrationDur > currentVideoTotal + 0.5) {
    const weights = project.storyboard.map((s) => Math.max(4, Array.from(s.spokenVoiceover || '').length));
    const sumW = weights.reduce((a, b) => a + b, 0);
    const targetTotal = Math.ceil(measuredNarrationDur + 1);
    shotsForRender = project.storyboard.map((s, i) => ({
      ...s,
      durationSec: Math.max(4, Math.min(25, Math.round((targetTotal * weights[i]) / sumW))),
    }));
    // Ensure sum is at least targetTotal so the final sentence isn't clipped by rounding
    const adjustedSum = shotsForRender.reduce((a, s) => a + s.durationSec, 0);
    if (adjustedSum < targetTotal && shotsForRender.length > 0) {
      shotsForRender[shotsForRender.length - 1] = {
        ...shotsForRender[shotsForRender.length - 1],
        durationSec: Math.min(25, shotsForRender[shotsForRender.length - 1].durationSec + (targetTotal - adjustedSum)),
      };
    }
    project.storyboard = shotsForRender;
    project = saveProject(project);
    shotsForRender = project.storyboard;
  }

  const srtText =
    mixMode === 'video_first'
      ? buildSrtFromStoryboardShots(shotsForRender)
      : project.audio.srtSubtitles || buildSrtFromStoryboardShots(shotsForRender);

  const rendered = await composeMasterTimelineMp4({
    shots: shotsForRender,
    materials: materials.map((m) => ({ bytes: m.bytes, mimeType: m.mimeType })),
    aspectRatio: project.aspectRatio,
    narrationBytes: narrationMedia?.bytes,
    bgmBytes: bgmMedia?.bytes,
    srtText,
    videoAudioVolume: project.audio.videoAudioVolume ?? 1.0,
    narrationMixMode: mixMode,
    burnSubtitles: project.audio.burnSubtitles,
    voiceVolume: project.audio.voiceVolume,
    bgmVolume: project.audio.bgmVolume,
    autoDucking: project.audio.autoDucking,
    highQuality: Boolean(options.highQuality),
  });

  const dims = dimensionsForAspect(project.aspectRatio);
  const revision = (project.runs[0]?.revision || 0) + 1;
  const masterArtifact = await saveMediaArtifactAndSync({
    projectId,
    kind: 'video',
    title: `${project.title} · 成片母版 v${revision} (${project.aspectRatio})`,
    mimeType: 'video/mp4',
    bytes: rendered.bytes,
    durationSec: rendered.durationSec,
    width: dims.width,
    height: dims.height,
    sourceMode: materials.some((m) => readMediaBytes(m.artifactId)?.record.sourceMode === 'live_ai')
      ? 'live_ai'
      : 'local_studio',
    model: 'ffmpeg-nle-compositor-v1',
    metadata: { revision, segmentsRendered: rendered.segmentsRendered, segmentsReused: rendered.segmentsReused },
  });

  const snapshot = JSON.parse(JSON.stringify(project.storyboard)) as StoryboardShot[];
  const checksumPayload = {
    projectId,
    revision,
    outputSha256: masterArtifact.sha256,
    shotArtifactIds: materials.map((m) => m.artifactId),
    narrationArtifactId: project.audio.narrationArtifactId,
    musicArtifactId: project.audio.musicArtifactId,
  };
  const manifestChecksum = createHash('sha256').update(JSON.stringify(checksumPayload)).digest('hex');

  const manifest: VideoRunManifest = {
    id: `run_${randomUUID().slice(0, 10)}`,
    projectId,
    revision,
    title: `${project.title} · Master v${revision}`,
    outputArtifactId: masterArtifact.id,
    outputSha256: masterArtifact.sha256,
    byteSize: masterArtifact.byteSize,
    durationSec: rendered.durationSec,
    plannedDurationSec: rendered.plannedDurationSec,
    aspectRatio: project.aspectRatio,
    highQuality: Boolean(options.highQuality),
    burnSubtitles: project.audio.burnSubtitles,
    autoDucking: project.audio.autoDucking,
    transitionsApplied: rendered.transitionsApplied,
    segmentsRendered: rendered.segmentsRendered,
    segmentsReused: rendered.segmentsReused,
    shotArtifactIds: materials.map((m) => m.artifactId),
    narrationArtifactId: project.audio.narrationArtifactId,
    musicArtifactId: project.audio.musicArtifactId,
    storyboardSnapshot: snapshot,
    manifestChecksum,
    createdAt: masterArtifact.createdAt,
  };

  project.latestMasterArtifactId = masterArtifact.id;
  project.runs = [manifest, ...project.runs];

  return { project: saveProject(project), manifest };
}

export function restoreStoryboardFromRun(projectId: string, runId: string): StudioProject {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const run = project.runs.find((r) => r.id === runId);
  if (!run) throw new Error('RUN_MANIFEST_NOT_FOUND');
  project.storyboard = JSON.parse(JSON.stringify(run.storyboardSnapshot));
  return saveProject(project);
}

export async function runContinuityReview(projectId: string): Promise<{
  project: StudioProject;
  report: string;
  sourceMode: 'live_ai' | 'local_studio';
}> {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const skills = readCreativeSkills();

  const live = await invokeTextOrNull(
    'continuity_review',
    `You are a Script Supervisor & Continuity Reviewer.${creativeGuidance(skills, 'review')}
Return JSON {"report": "concise shot-by-shot review in Chinese", "flaggedShotIndices": [number]}`,
    JSON.stringify({
      conception: project.conception,
      ingredients: project.screenplay.ingredients,
      shots: project.storyboard.map((s, i) => ({
        index: i,
        timestamp: s.timestamp,
        shotSize: s.shotSize,
        cameraMotion: s.cameraMotion,
        ingredientIds: s.ingredientIds,
        visualScene: s.visualScene,
        spokenVoiceover: s.spokenVoiceover,
        hasVisual: Boolean(s.activeTakeArtifactId || s.startFrameArtifactId),
      })),
    }),
    { json: true, temperature: 0.3, maxOutputTokens: 2500 },
  );

  if (live) {
    const parsed = parseJsonResponse<any>(live.text);
    const flagged = new Set<number>(Array.isArray(parsed.flaggedShotIndices) ? parsed.flaggedShotIndices : []);
    project.storyboard = project.storyboard.map((s, idx) => ({
      ...s,
      continuityStatus: flagged.has(idx) ? 'needs_revision' : s.activeTakeArtifactId ? 'approved' : 'pending',
    }));
    return {
      project: saveProject(project),
      report: String(parsed.report || '已完成跨镜头连续性审阅。'),
      sourceMode: 'live_ai',
    };
  }

  const lines: string[] = [];
  for (let i = 0; i < project.storyboard.length; i++) {
    const s = project.storyboard[i];
    const spokenChars = Array.from((s.spokenVoiceover || '').replace(/\s+/g, '')).length;
    const maxRecommended = Math.round(s.durationSec * 4.4);
    const hasMedia = Boolean(s.activeTakeArtifactId || s.startFrameArtifactId);
    if (spokenChars > maxRecommended) {
      lines.push(`• 第 ${i + 1} 镜 (${s.timestamp})：口播 ${spokenChars} 字偏密（建议 ≤ ${maxRecommended} 字），注意留出停顿。`);
      s.continuityStatus = 'needs_revision';
    } else if (!hasMedia) {
      lines.push(`• 第 ${i + 1} 镜 (${s.timestamp})：尚未生成画面 Take，合成母版时将自动补齐。`);
    } else {
      lines.push(`• 第 ${i + 1} 镜 (${s.timestamp} · ${s.shotSize})：景别、Ingredients 锚点与口播时长匹配良好。`);
      s.continuityStatus = 'approved';
    }
  }
  return {
    project: saveProject(project),
    report: lines.join('\n'),
    sourceMode: 'local_studio',
  };
}

export { listProjectArtifacts };
