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
  kind: 'character' | 'location' | 'prop' | 'style';
  name: string;
  summary: string;
  visualPrompt: string;
  continuityRules: string;
  artifactId?: string;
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
  visualScene: string;
  spokenVoiceover: string;
  onScreenText: string;
  soundEffect: string;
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
  voiceMode: 'continuous' | 'per_shot';
  voiceVolume: number; // 0..1.5
  bgmVolume: number; // 0..0.6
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

export interface StudioProject {
  id: string;
  title: string;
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
