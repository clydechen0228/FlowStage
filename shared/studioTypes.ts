import type { AnimationProgram } from './animationProgram';

export type AspectRatio = '16:9' | '9:16';
export type FilmGenre = 'narrative_short' | 'brand_film' | 'knowledge_essay' | 'product_cinema' | 'motion_poem';
export type FilmPacing = 'contemplative' | 'balanced' | 'dynamic';
export type ProductionRoute = 'veo_video' | 'keyframes_video' | 'motion_svg';
export type ShotTransition = 'cut' | 'dissolve' | 'fade-black' | 'j-cut' | 'l-cut';
export type CameraMotionId =
  | 'static'
  | 'dolly-in'
  | 'dolly-out'
  | 'pan-left'
  | 'pan-right'
  | 'tracking'
  | 'orbit'
  | 'crane-up'
  | 'handheld';

export interface FlowIngredient {
  id: string;
  globalAssetId?: string;
  variantLabel?: string;
  voiceId?: string;
  kind: 'character' | 'location' | 'prop' | 'style';
  name: string;
  summary: string;
  visualPrompt: string;
  continuityRules: string;
  artifactId?: string;
}

export interface GlobalAssetRecord {
  id: string;
  seriesId?: string;
  seriesTitle?: string;
  kind: 'character' | 'location' | 'prop' | 'style';
  name: string;
  variantLabel: string; // e.g. "基础定妆" / "第2集·战损版" / "官服换装版"
  parentAssetId?: string; // If this is a story-state variant, links to the base character/prop so face stays locked!
  voiceId?: string; // Locked Gemini/Chirp voice ID for characters across all episodes
  summary: string;
  visualPrompt: string;
  continuityRules: string;
  artifactId?: string;
  sourceEpisode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoryActBeat {
  act: 'Act I · 开场立意' | 'Act II · 递进展开' | 'Act III · 收束余韵';
  beatTitle: string;
  summary: string;
  targetSeconds: number;
}

export interface ScreenplayPackage {
  logline: string;
  theme: string;
  emotionalArc: string;
  acts: StoryActBeat[];
  fullScript: string;
  ingredients: FlowIngredient[];
  generatedBy?: string;
  updatedAt: string;
}

export interface DirectorConception {
  title: string;
  narrativeArc: string;
  visualStyle: string;
  colorPalette: string;
  hexSwatches: string[];
  cameraLanguage: string;
  transitionStyle: string;
  soundDirection: string;
  musicDirection: string;
  scriptReview: string;
  defaultRoute: ProductionRoute;
  approved: boolean;
  generatedBy?: string;
  updatedAt: string;
}

export interface ShotArtDirection {
  prompt: string;
  negativePrompt: string;
  veoFlowPrompt: string;
  motionNotes: string;
  lightingNotes: string;
}

export interface ShotTake {
  id: string;
  artifactId: string;
  kind: 'video' | 'image';
  route: ProductionRoute;
  model: string;
  sourceMode: 'live_ai' | 'local_studio' | 'uploaded';
  durationSec?: number;
  createdAt: string;
  notes?: string;
}

export type ComicEffectId =
  | 'none'
  | 'zoom_punch'
  | 'screen_shake'
  | 'speed_lines'
  | 'ember_sparks'
  | 'rain_noir'
  | 'ink_flash'
  | 'scroll_title';

export const COMIC_EFFECT_OPTIONS: ReadonlyArray<{ id: ComicEffectId; label: string; desc: string }> = [
  { id: 'none', label: '无特效 (标准电影)', desc: '保持常规电影运镜' },
  { id: 'scroll_title', label: '古风卷轴章节卡', desc: '宋韵朱砂印章 + 卷轴大标题，适合开篇与转场' },
  { id: 'rain_noir', label: '雨夜墨韵氛围', desc: '斜织雨丝 + 冷月闪光 + 暗角，适合历史悬疑夜戏' },
  { id: 'zoom_punch', label: '漫剧急推冲击 (Zoom Punch)', desc: '快速推镜 + 放射状速度线，适合登场与反转' },
  { id: 'screen_shake', label: '高燃震屏爆发 (Screen Shake)', desc: '高频震屏 + 冲击闪光，适合开火/碰撞/震惊时刻' },
  { id: 'speed_lines', label: '漫画高速速度线', desc: '斜向疾驰线条 + 强追踪运镜，适合追击与拔刀' },
  { id: 'ember_sparks', label: '战火火星硝烟', desc: '暖红火光 + 飞溅火星粒子，适合古战场与火器对决' },
  { id: 'ink_flash', label: '水墨剑气闪击', desc: '豪放泼墨笔触 + 刀光高光，适合武侠/古风绝杀' },
];

export interface DialogueLine {
  id: string;
  speaker: string;
  voiceId: string;
  text: string;
}

export interface ShotDialogueTurn {
  id: string;
  speaker: string;
  voiceId?: string;
  position?: 'left' | 'center' | 'right' | 'offscreen';
  text: string;
}

export interface StoryboardShot {
  id: string;
  index: number;
  timestamp: string; // e.g. "00:00 - 00:06"
  durationSec: number;
  purpose: string;
  shotSize: 'EWS 远景' | 'WS 全景' | 'MS 中景' | 'MCU 近景' | 'CU 特写' | 'ECU 微距';
  cameraMotion: CameraMotionId;
  lens: string;
  transition: ShotTransition;
  productionRoute: ProductionRoute;
  ingredientIds: string[];
  sceneContinuity?: 'continue_prev' | 'new_scene';
  characterBlocking?: string;
  dialogueTurns?: ShotDialogueTurn[];
  visualScene: string;
  spokenVoiceover: string;
  onScreenText: string;
  soundEffect: string;
  comicEffect?: ComicEffectId;
  comicOverlayText?: string;
  artDirection?: ShotArtDirection;
  startFrameArtifactId?: string;
  endFrameArtifactId?: string;
  activeTakeArtifactId?: string;
  takes: ShotTake[];
  animationProgram?: AnimationProgram;
  animationCode?: string;
  continuityStatus: 'pending' | 'approved' | 'needs_revision';
  continuityNote?: string;
}

export type MusicMoodId = 'cinematic' | 'nocturne' | 'pulse' | 'ambient432';

export interface AudioProduction {
  voiceId: string;
  voiceStyle: string;
  voiceMode: 'continuous' | 'per_shot' | 'multi_cast';
  voiceCast?: Record<string, string>;
  dialogueScript?: DialogueLine[];
  narrationMixMode?: 'video_first' | 'balanced' | 'narration_only';
  videoAudioVolume?: number; // 0..1.5
  voiceVolume: number; // 0..1.5
  bgmVolume: number; // 0..1.0
  autoDucking: boolean;
  burnSubtitles: boolean;
  narrationArtifactId?: string;
  narrationSourceMode?: 'live_ai' | 'local_studio' | 'uploaded';
  narrationModel?: string;
  measuredNarrationSec?: number;
  srtSubtitles?: string;
  musicMode: 'lyria' | 'procedural';
  musicMood: MusicMoodId;
  musicVocalMode?: 'instrumental' | 'song';
  musicStyleId?: import('./musicStyle').MusicStyleId;
  musicEnergy?: import('./musicStyle').MusicEnergy;
  musicLengthMode?: 'clip' | 'full';
  musicLyrics?: string;
  musicPrompt: string;
  musicArtifactId?: string;
  musicSourceMode?: 'live_ai' | 'local_studio' | 'uploaded';
  musicModel?: string;
  measuredMusicSec?: number;
}

export interface VideoRunManifest {
  id: string;
  projectId: string;
  revision: number;
  title: string;
  outputArtifactId: string;
  outputSha256: string;
  byteSize: number;
  durationSec: number;
  plannedDurationSec: number;
  aspectRatio: AspectRatio;
  highQuality: boolean;
  burnSubtitles: boolean;
  autoDucking: boolean;
  transitionsApplied: number;
  segmentsRendered: number;
  segmentsReused: number;
  shotArtifactIds: string[];
  narrationArtifactId?: string;
  musicArtifactId?: string;
  storyboardSnapshot: StoryboardShot[];
  manifestChecksum: string;
  createdAt: string;
}

export interface MediaArtifactRecord {
  id: string;
  projectId: string;
  kind: 'image' | 'video' | 'audio' | 'subtitle' | 'flow_pack';
  title: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  filename: string;
  durationSec?: number | null;
  width?: number | null;
  height?: number | null;
  sourceMode: 'live_ai' | 'local_studio' | 'uploaded';
  model?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface BatchJobLogEntry {
  time: string;
  level: 'info' | 'warn' | 'error' | 'ok';
  message: string;
}

export interface BatchJobState {
  id: string;
  projectId: string;
  status: 'running' | 'paused' | 'completed' | 'failed';
  targetShotIndices: number[];
  completedShotIndices: number[];
  currentShotIndex: number | null;
  generateKeyframesFirst: boolean;
  error?: string;
  logs?: BatchJobLogEntry[];
  startedAt: string;
  updatedAt: string;
}

export interface SeasonEpisodeOutline {
  episodeNumber: number;
  title: string;
  summary: string;
  cliffhanger: string;
}

export interface SeriesContinuityState {
  seasonArc: SeasonEpisodeOutline[];
  continuityLedger: string[];
  lastEpisodeFinalFrameArtifactId?: string;
  updatedAt: string;
}

export interface StudioProject {
  id: string;
  title: string;
  seriesId?: string;
  seriesTitle?: string;
  episodeNumber?: number;
  previousEpisodeRecap?: string;
  seriesContinuity?: SeriesContinuityState;
  comicStyleMode?: boolean;
  genre: FilmGenre;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  targetShotSec: number;
  pacing: FilmPacing;
  premise: string;
  screenplay: ScreenplayPackage;
  conception: DirectorConception;
  storyboard: StoryboardShot[];
  audio: AudioProduction;
  latestMasterArtifactId?: string;
  runs: VideoRunManifest[];
  createdAt: string;
  updatedAt: string;
}
