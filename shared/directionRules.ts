import type {
  AspectRatio,
  CameraMotionId,
  DirectorConception,
  FlowIngredient,
  ShotTransition,
  StoryboardShot,
} from './studioTypes';

export const CAMERA_CONTROLS: Array<{
  id: CameraMotionId;
  label: string;
  flowPrompt: string;
  detail: string;
}> = [
  { id: 'static', label: '固定机位 Static', flowPrompt: 'locked-off tripod static camera, subtle natural subject motion', detail: '适合对白、沉思与稳定构图' },
  { id: 'dolly-in', label: '稳定缓推 Dolly In', flowPrompt: 'smooth slow dolly-in push toward subject, shallow depth of field', detail: '逐步聚焦人物情绪与核心细节' },
  { id: 'dolly-out', label: '缓慢拉远 Dolly Out', flowPrompt: 'gentle dolly-out revealing surrounding environment and spatial scale', detail: '从局部细节退向宏大空间收束' },
  { id: 'pan-left', label: '向左摇移 Pan Left', flowPrompt: 'controlled cinematic pan left across the scene', detail: '建立横向空间关系与视线引导' },
  { id: 'pan-right', label: '向右横移 Truck/Pan Right', flowPrompt: 'smooth lateral tracking pan right with parallax depth', detail: '利用前景遮挡展现空间纵深' },
  { id: 'tracking', label: '平稳跟拍 Tracking', flowPrompt: 'gimbal tracking shot following subject movement at constant distance', detail: '跟随角色行走或连续动作' },
  { id: 'orbit', label: '环绕运镜 Orbit 45°', flowPrompt: 'subtle orbital arc camera movement around the hero subject', detail: '增强立体雕塑感与戏剧张力' },
  { id: 'crane-up', label: '升镜揭示 Crane Up', flowPrompt: 'slow crane boom upward elevating perspective over the scene', detail: '适合开场建立世界观或结尾升华' },
  { id: 'handheld', label: '轻手持纪实 Handheld', flowPrompt: 'organic subtle handheld cinema camera with natural breathing micro-motion', detail: '营造真实临场感与贴近呼吸感' },
];

export const TRANSITION_CONTROLS: Array<{
  id: ShotTransition;
  label: string;
  executable: boolean;
  detail: string;
}> = [
  { id: 'cut', label: '直接切换 Hard Cut', executable: true, detail: '节奏利落清晰，FFmpeg 精确直切' },
  { id: 'dissolve', label: '柔和叠化 Cross Dissolve', executable: true, detail: '0.5s 画面交叉溶解，适合情绪延续' },
  { id: 'fade-black', label: '淡黑转场 Dip to Black', executable: true, detail: '0.5s 黑场呼吸，适合时空或幕间转换' },
  { id: 'j-cut', label: '声音先行 J-Cut', executable: true, detail: '下一镜声音提前 0.35s 切入引领画面' },
  { id: 'l-cut', label: '声音延续 L-Cut', executable: true, detail: '上一镜余音延展到新画面自然过渡' },
];

export const SHOT_SIZES: StoryboardShot['shotSize'][] = [
  'EWS 远景',
  'WS 全景',
  'MS 中景',
  'MCU 近景',
  'CU 特写',
  'ECU 微距',
];

export function formatTimecode(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseTimecodeRange(timestamp?: string): { start: number; end: number; duration: number } | null {
  const match = /^(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})$/.exec((timestamp || '').trim());
  if (!match) return null;
  const m1 = Number(match[1]);
  const s1 = Number(match[2]);
  const m2 = Number(match[3]);
  const s2 = Number(match[4]);
  if (s1 > 59 || s2 > 59) return null;
  const start = m1 * 60 + s1;
  const end = m2 * 60 + s2;
  if (end <= start || end > 600) return null;
  return { start, end, duration: end - start };
}

export function normalizeContiguousStoryboard<T extends { timestamp: string; durationSec: number }>(shots: T[]): {
  shots: T[];
  totalDurationSec: number;
} {
  let cursor = 0;
  const normalized = shots.map((shot) => {
    const parsed = parseTimecodeRange(shot.timestamp);
    const dur = Math.max(2, Math.min(30, Math.round(shot.durationSec || parsed?.duration || 6)));
    const nextTimestamp = `${formatTimecode(cursor)} - ${formatTimecode(cursor + dur)}`;
    cursor += dur;
    return { ...shot, durationSec: dur, timestamp: nextTimestamp };
  });
  return { shots: normalized, totalDurationSec: cursor };
}

export function estimateSpokenSeconds(text: string): { charCount: number; estimatedSec: number } {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return { charCount: 0, estimatedSec: 0 };
  const cjk = (cleaned.match(/[\u4e00-\u9fff]/g) || []).length;
  const latinWords = cleaned
    .replace(/[\u4e00-\u9fff]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  const charCount = cjk + latinWords;
  // Natural cinematic Mandarin narration ~ 4.0 chars/sec, English ~ 2.4 words/sec
  const estimatedSec = Math.round((cjk / 4.0 + latinWords / 2.4) * 10) / 10;
  return { charCount, estimatedSec };
}

export function compileGoogleFlowVeoPrompt(
  shot: StoryboardShot,
  conception: DirectorConception,
  ingredients: FlowIngredient[],
  aspectRatio: AspectRatio,
): string {
  const cam = CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion) || CAMERA_CONTROLS[1];
  const boundIngredients = ingredients.filter((ing) => shot.ingredientIds.includes(ing.id));
  const ingredientAnchor = boundIngredients.length
    ? boundIngredients.map((i) => `[${i.kind.toUpperCase()} · ${i.name}]: ${i.visualPrompt} (${i.continuityRules})`).join(' | ')
    : '';
  const cleanVisual = (shot.visualScene || '')
    .split(/(?<=[。.!！?？])|\n/)
    .filter((line) => !/(屏幕文字|字幕|花字|on-screen text|subtitle|caption)/i.test(line))
    .join(' ')
    .trim();

  const rawSpoken = (shot.spokenVoiceover || '').trim();
  const isNarratorOnly = /^【\s*(旁白|解说|画外音|Narrator)\s*】/i.test(rawSpoken);
  const cleanDialogue = rawSpoken.replace(/^【[^】]+】\s*/, '').trim();
  const foleyHint = (shot.soundEffect || '').trim();
  const blockingLine = (shot.characterBlocking || '').trim()
    ? `Multi-character spatial blocking & 180-degree axis: ${shot.characterBlocking!.trim()}.`
    : '';
  const continuityLine =
    shot.sceneContinuity === 'continue_prev'
      ? `Continuous-scene cut: seamlessly match the previous shot's lighting, weather, wardrobe details, prop positions, and screen-direction eye-line.`
      : '';

  const turns = Array.isArray(shot.dialogueTurns) ? shot.dialogueTurns.filter((t) => t.text?.trim()) : [];
  let audioDirection = '';
  if (turns.length > 0) {
    const posLabel = (p?: string) =>
      p === 'left' ? 'on the LEFT' : p === 'right' ? 'on the RIGHT' : p === 'center' ? 'in the CENTER' : p === 'offscreen' ? 'OFF-SCREEN' : 'on screen';
    const turnStr = turns
      .map((t, i) => `Turn ${i + 1}: ${t.speaker} (${posLabel(t.position)}) speaks clearly in natural Mandarin Chinese with accurate lip-sync: "${t.text.trim()}"`)
      .join('; ');
    audioDirection = `Native Audio & Multi-Character Mandarin Dialogue: ${turnStr}. Background foley & sound design: ${foleyHint || 'realistic cinematic environment ambience, footsteps, wind, and atmospheric sound effects'}.`;
  } else if (cleanDialogue && !isNarratorOnly) {
    audioDirection = `Native Audio & Mandarin Dialogue: The character speaks clearly in natural, expressive Mandarin Chinese with accurate lip-sync and emotional delivery: "${cleanDialogue}". Background foley & sound design: ${foleyHint || 'realistic cinematic environment ambience, footsteps, wind, and atmospheric sound effects'}.`;
  } else {
    audioDirection = `Native Audio & Cinematic Sound Design: Rich, immersive realistic foley and ambient sound (${foleyHint || 'heavy atmospheric ambience, realistic environment sounds, subtle cloth and motion foley'}); no random background chatter or off-screen voiceover.`;
  }

  return [
    `Cinematic ${aspectRatio === '16:9' ? 'widescreen 16:9' : 'vertical 9:16'} film shot (${shot.durationSec}s).`,
    `Shot framing: ${shot.shotSize}, lens ${shot.lens || '35mm anamorphic prime'}.`,
    `Camera direction: ${cam.flowPrompt}.`,
    `Scene action & composition: ${cleanVisual}.`,
    blockingLine,
    continuityLine,
    audioDirection,
    ingredientAnchor ? `Consistent Flow Ingredients (preserve exact face, hair, costume, and props): ${ingredientAnchor}.` : '',
    `Visual style & color script: ${conception.visualStyle}; palette ${conception.colorPalette}.`,
    `Physically grounded motion, natural gravity and contact shadows. No on-screen text, subtitles, watermarks, logos, split-screen borders, or poster typography.`,
  ]
    .filter(Boolean)
    .join(' ');
}
