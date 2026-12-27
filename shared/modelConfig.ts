export const modelProviders = [
  'gemini_text',
  'vertex_text',
  'openai_text',
  'gemini_image',
  'vertex_image',
  'openai_image',
  'veo_video',
  'vertex_veo',
  'gemini_tts',
  'vertex_tts',
  'openai_tts',
  'lyria_music',
  'vertex_lyria',
] as const;

export type ModelProvider = (typeof modelProviders)[number];

export type ModelCapability = 'text' | 'image' | 'video' | 'tts' | 'music';

export const providerLabels: Record<ModelProvider, string> = {
  gemini_text: 'Google AI Studio · Gemini 文本',
  vertex_text: 'Google Cloud Vertex AI · Gemini 文本',
  openai_text: 'OpenAI 兼容网关 (DeepSeek / GLM / Qwen / OpenRouter)',
  gemini_image: 'Google AI Studio · Nano Banana / Gemini 生图',
  vertex_image: 'Google Cloud Vertex AI · Nano Banana / Imagen 4',
  openai_image: 'OpenAI 兼容生图 / 本地 Qwen-Image (vLLM-Omni)',
  veo_video: 'Google AI Studio · Veo 3.1 / Gemini Omni 视频',
  vertex_veo: 'Google Cloud Vertex AI · Veo 3.1 视频生成',
  gemini_tts: 'Google AI Studio · Gemini TTS 自然配音',
  vertex_tts: 'Google Cloud · Chirp 3 HD 语音合成',
  openai_tts: 'OpenAI 兼容语音合成 (/audio/speech)',
  lyria_music: 'Google AI Studio · Lyria 原创配乐与歌曲',
  vertex_lyria: 'Google Cloud Vertex AI · Lyria 2 配乐',
};

export const providerCapability = (provider: ModelProvider): ModelCapability => {
  if (['gemini_text', 'vertex_text', 'openai_text'].includes(provider)) return 'text';
  if (['gemini_image', 'vertex_image', 'openai_image'].includes(provider)) return 'image';
  if (['veo_video', 'vertex_veo'].includes(provider)) return 'video';
  if (['gemini_tts', 'vertex_tts', 'openai_tts'].includes(provider)) return 'tts';
  return 'music';
};

export const isVertexProvider = (provider: ModelProvider): boolean =>
  provider.startsWith('vertex_');

export const isOpenAiCompatProvider = (provider: ModelProvider): boolean =>
  provider.startsWith('openai_');

export const modelFeatures = [
  ['writer_script', '编剧台 · 剧本与世界观设定 (Ingredients)', 'text'],
  ['director_conception', '导演台 · 整片视听构思与剧本审阅', 'text'],
  ['director_storyboard', '导演台 · 自动拆镜、机位运镜与 Google Flow 调度', 'text'],
  ['shot_art_design', '制作台 · 单镜美术指导与 Veo 提示词精修', 'text'],
  ['motion_graphics_code', '制作台 · 可编程矢量动态图形 (SVG/JSX 帧表达式)', 'text'],
  ['continuity_review', '审片台 · 跨镜头连续性与修订诊断', 'text'],
  ['ingredient_image', '制作台 · Flow Ingredients 角色设定与首尾关键帧 (Nano Banana / Imagen)', 'image'],
  ['shot_video', '制作台 · 动态视频镜头生成 (Veo 3.1 / Gemini Omni 1.1)', 'video'],
  ['voice_narration', '声音工坊 · 连续口播与对白配音 (Gemini TTS / Chirp 3)', 'tts'],
  ['music_score', '声音工坊 · 30秒电影配乐/歌曲 (Lyria 3 Clip / Lyria 2)', 'music'],
  ['music_long', '声音工坊 · 整首原创歌曲与配乐 (Lyria 3.5)', 'music'],
] as const;

export type ModelFeature = (typeof modelFeatures)[number][0];

export const environmentReferences = [
  '',
  'GEMINI_API_KEY',
  'GEMINI_IMAGE_API_KEY',
  'GEMINI_VIDEO_API_KEY',
  'GEMINI_TTS_API_KEY',
  'GEMINI_MUSIC_API_KEY',
  'VERTEX_ACCESS_TOKEN',
  'OPENAI_COMPAT_API_KEY',
  'OPENAI_COMPAT_BASE_URL',
  'DEEPSEEK_API_KEY',
  'DEEPSEEK_BASE_URL',
  'GLM_API_KEY',
  'GLM_BASE_URL',
  'QWEN_IMAGE_API_KEY',
  'QWEN_IMAGE_BASE_URL',
] as const;

export interface ModelProfile {
  id: string;
  label: string;
  provider: ModelProvider;
  model: string;
  enabled: boolean;
  keyRef: string;
  urlRef: string;
  gcpProject?: string;
  gcpLocation?: string;
  fallbackId?: string;
  inputPrice: number | null;
  outputPrice: number | null;
  callPrice: number | null;
  currency: 'CNY' | 'USD';
}

export interface ModelConfiguration {
  profiles: ModelProfile[];
  bindings: Record<ModelFeature, string>;
  externalMcp?: {
    veoUrl?: string;
    nanobananaUrl?: string;
    lyriaUrl?: string;
    chirp3Url?: string;
    avtoolUrl?: string;
  };
}

export const profileKeyReferences = (provider: ModelProvider): readonly string[] => {
  if (isVertexProvider(provider)) return ['', 'VERTEX_ACCESS_TOKEN'];
  if (provider === 'openai_text') return ['', 'OPENAI_COMPAT_API_KEY', 'DEEPSEEK_API_KEY', 'GLM_API_KEY'];
  if (provider === 'openai_image') return ['', 'QWEN_IMAGE_API_KEY', 'OPENAI_COMPAT_API_KEY'];
  if (provider === 'openai_tts') return ['', 'OPENAI_COMPAT_API_KEY'];
  return [
    '',
    'GEMINI_API_KEY',
    'GEMINI_IMAGE_API_KEY',
    'GEMINI_VIDEO_API_KEY',
    'GEMINI_TTS_API_KEY',
    'GEMINI_MUSIC_API_KEY',
  ];
};

export const profileUrlReferences = (provider: ModelProvider): readonly string[] => {
  if (provider === 'openai_text') return ['', 'OPENAI_COMPAT_BASE_URL', 'DEEPSEEK_BASE_URL', 'GLM_BASE_URL'];
  if (provider === 'openai_image') return ['', 'QWEN_IMAGE_BASE_URL', 'OPENAI_COMPAT_BASE_URL'];
  if (provider === 'openai_tts') return ['', 'OPENAI_COMPAT_BASE_URL'];
  return [''];
};

export function validateModelConfiguration(value: unknown): ModelConfiguration {
  const c = value as ModelConfiguration;
  if (!c || !Array.isArray(c.profiles) || c.profiles.length < 1 || c.profiles.length > 50 || !c.bindings) {
    throw new Error('INVALID_MODEL_CONFIGURATION');
  }
  const ids = new Set<string>();
  for (const p of c.profiles) {
    if (
      !p ||
      typeof p.id !== 'string' ||
      !/^[-a-zA-Z0-9_]{1,80}$/.test(p.id) ||
      ids.has(p.id) ||
      typeof p.label !== 'string' ||
      !p.label.trim() ||
      p.label.length > 100 ||
      !modelProviders.includes(p.provider) ||
      typeof p.model !== 'string' ||
      !p.model.trim() ||
      p.model.length > 160 ||
      typeof p.enabled !== 'boolean' ||
      !environmentReferences.includes(p.keyRef as any) ||
      !environmentReferences.includes(p.urlRef as any) ||
      !['CNY', 'USD'].includes(p.currency) ||
      [p.inputPrice, p.outputPrice, p.callPrice].some(
        (x) => x !== null && x !== undefined && (!Number.isFinite(x) || x < 0 || x > 1_000_000),
      )
    ) {
      throw new Error('INVALID_MODEL_PROFILE');
    }
    if (p.gcpProject !== undefined && (typeof p.gcpProject !== 'string' || p.gcpProject.length > 120)) {
      throw new Error('INVALID_MODEL_PROFILE');
    }
    if (p.gcpLocation !== undefined && (typeof p.gcpLocation !== 'string' || p.gcpLocation.length > 80)) {
      throw new Error('INVALID_MODEL_PROFILE');
    }
    ids.add(p.id);
  }

  for (const [feature, , capability] of modelFeatures) {
    const bound = c.profiles.find((p) => p.id === c.bindings[feature]);
    if (!bound || providerCapability(bound.provider) !== capability) {
      throw new Error('MODEL_CAPABILITY_MISMATCH');
    }
  }

  for (const p of c.profiles) {
    if (p.fallbackId) {
      const fb = c.profiles.find((f) => f.id === p.fallbackId);
      if (!fb || fb.id === p.id || providerCapability(fb.provider) !== providerCapability(p.provider) || fb.fallbackId) {
        throw new Error('INVALID_MODEL_FALLBACK');
      }
    }
  }

  const cleanUrl = (u?: string) => (typeof u === 'string' && u.length <= 300 ? u.trim() : '');
  const externalMcp = c.externalMcp
    ? {
        veoUrl: cleanUrl(c.externalMcp.veoUrl),
        nanobananaUrl: cleanUrl(c.externalMcp.nanobananaUrl),
        lyriaUrl: cleanUrl(c.externalMcp.lyriaUrl),
        chirp3Url: cleanUrl(c.externalMcp.chirp3Url),
        avtoolUrl: cleanUrl(c.externalMcp.avtoolUrl),
      }
    : {};

  return {
    profiles: c.profiles.map((p) => ({
      id: p.id,
      label: p.label.trim(),
      provider: p.provider,
      model: p.model.trim(),
      enabled: p.enabled,
      keyRef: p.keyRef || '',
      urlRef: p.urlRef || '',
      gcpProject: p.gcpProject?.trim() || undefined,
      gcpLocation: p.gcpLocation?.trim() || undefined,
      fallbackId: p.fallbackId || undefined,
      inputPrice: p.inputPrice ?? null,
      outputPrice: p.outputPrice ?? null,
      callPrice: p.callPrice ?? null,
      currency: p.currency,
    })),
    bindings: Object.fromEntries(modelFeatures.map(([f]) => [f, c.bindings[f]])) as ModelConfiguration['bindings'],
    externalMcp,
  };
}
