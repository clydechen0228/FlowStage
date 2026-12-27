import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { db } from './db';
import { cloudReadCollection, cloudWriteDoc } from './cloudStore';
import {
  isOpenAiCompatProvider,
  isVertexProvider,
  modelFeatures,
  providerCapability,
  validateModelConfiguration,
  type ModelConfiguration,
  type ModelFeature,
  type ModelProfile,
  type ModelProvider,
} from '../shared/modelConfig';
import {
  defaultCreativeSkills,
  validateCreativeSkills,
  type CreativeSkillsConfig,
} from '../shared/creativeSkills';

interface CachedCredential {
  profileId: string;
  apiKey: string;
  apiKeyMask: string;
  baseUrl: string;
  source: 'env_import' | 'online';
  updatedAt: string;
}

const secretCache = new Map<string, CachedCredential>();
let derivedKeyCache: { raw: string; key: Buffer } | null = null;
let envSeededOnce = false;

function masterSecret(): string {
  return process.env.MODEL_CREDENTIALS_MASTER_KEY?.trim() || 'flowstage-local-aes256gcm-master-v1';
}

function encryptionKey(): Buffer {
  const raw = masterSecret();
  if (derivedKeyCache && derivedKeyCache.raw === raw) return derivedKeyCache.key;
  const key = scryptSync(raw, 'flowstage-model-credentials-salt-v1', 32);
  derivedKeyCache = { raw, key };
  return key;
}

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) return '****';
  return `****${trimmed.slice(-4)}`;
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored: string | null | undefined): string {
  if (!stored || typeof stored !== 'string') return '';
  const parts = stored.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const data = Buffer.from(parts[3], 'hex');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function validateBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('INVALID_MODEL_BASE_URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('INVALID_MODEL_BASE_URL');
  }
  return trimmed.replace(/\/$/, '');
}

export function defaultModelConfiguration(): ModelConfiguration {
  const e = process.env;
  const gcpProject = e.GOOGLE_CLOUD_PROJECT || '';
  const gcpLocation = e.GOOGLE_CLOUD_LOCATION || 'us-central1';

  const make = (
    id: string,
    label: string,
    provider: ModelProvider,
    model: string,
    keyRef = '',
    urlRef = '',
    extra: Partial<ModelProfile> = {},
  ): ModelProfile => ({
    id,
    label,
    provider,
    model,
    enabled: true,
    keyRef,
    urlRef,
    inputPrice: null,
    outputPrice: null,
    callPrice: null,
    currency: 'USD',
    ...extra,
  });

  const profiles: ModelProfile[] = [
    make('gemini-pro-studio', 'Gemini 3.8 Flash · 编剧与导演主力 (AI Studio)', 'gemini_text', 'gemini-3.8-flash', 'GEMINI_API_KEY', '', {
      fallbackId: 'glm-compat',
    }),
    make('gemini-flash-studio', 'Gemini 3.1 Flash Lite · 高速编排 (AI Studio)', 'gemini_text', 'gemini-3.1-flash-lite', 'GEMINI_API_KEY', '', {
      fallbackId: 'glm-compat',
    }),
    make('scentora-gemini-text', 'Scentora · Gemini 3.8 Flash (AI Studio)', 'gemini_text', 'gemini-3.8-flash', 'GEMINI_API_KEY', '', {
      fallbackId: 'glm-compat',
    }),
    make('scentora-gemini-lite', 'Scentora · Gemini 3.1 Flash Lite (AI Studio)', 'gemini_text', 'gemini-3.1-flash-lite', 'GEMINI_API_KEY', '', {
      fallbackId: 'glm-compat',
    }),
    make('vertex-gemini-pro', 'Vertex AI · Gemini 3.8 Flash (GCP)', 'vertex_text', 'gemini-3.8-flash', 'VERTEX_ACCESS_TOKEN', '', {
      gcpProject,
      gcpLocation,
    }),
    make('glm-compat', 'Scentora · GLM / OpenAI 兼容网关', 'openai_text', e.GLM_MODEL || 'deepseek-v4.1-flash-1017', 'GLM_API_KEY', 'GLM_BASE_URL', {
      currency: 'CNY',
    }),
    make(
      'deepseek-compat',
      'Scentora · DeepSeek 文本网关',
      'openai_text',
      e.DEEPSEEK_MODEL || 'deepseek-chat',
      'DEEPSEEK_API_KEY',
      'DEEPSEEK_BASE_URL',
      { currency: 'CNY' },
    ),
    make(
      'nanobanana-studio',
      'Scentora · Gemini 3 Pro Image 生图 (AI Studio)',
      'gemini_image',
      e.GEMINI_IMAGE_MODEL || 'gemini-3-pro-image',
      'GEMINI_IMAGE_API_KEY',
    ),
    make('vertex-imagen4', 'Vertex AI · Imagen 4 (GCP)', 'vertex_image', 'imagen-4.0-generate-001', 'VERTEX_ACCESS_TOKEN', '', {
      gcpProject,
      gcpLocation,
    }),
    make(
      'qwen-image-local',
      'Scentora · Qwen-Image-2.1 (vLLM / OpenAI 兼容生图)',
      'openai_image',
      e.QWEN_IMAGE_MODEL || 'Qwen/Qwen-Image-2.1',
      'QWEN_IMAGE_API_KEY',
      'QWEN_IMAGE_BASE_URL',
      { currency: 'CNY' },
    ),
    make('veo31-studio', 'Google Flow · Veo 3.1 动态视频 (AI Studio / Vertex)', 'veo_video', 'veo-3.1-generate-preview', 'GEMINI_VIDEO_API_KEY'),
    make('scentora-gemini-omni', 'Scentora · Gemini Omni 1.2 Flash 动态视频 (AI Studio)', 'veo_video', e.GEMINI_OMNI_MODEL || 'gemini-omni-1.2-flash', 'GEMINI_VIDEO_API_KEY'),
    make('vertex-veo31', 'Vertex AI · Veo 3.1 电影视频 (GCP)', 'vertex_veo', 'veo-3.1-generate-001', 'VERTEX_ACCESS_TOKEN', '', {
      gcpProject,
      gcpLocation,
    }),
    make('gemini-tts-studio', 'Scentora · Gemini 2.5 Flash TTS 自然配音 (AI Studio)', 'gemini_tts', 'gemini-2.5-flash-preview-tts', 'GEMINI_TTS_API_KEY'),
    make('vertex-chirp3', 'Google Cloud · Chirp 3 HD 电影旁白 (GCP)', 'vertex_tts', 'cmn-CN-Chirp3-HD-Aoede', 'VERTEX_ACCESS_TOKEN', '', {
      gcpProject,
      gcpLocation,
    }),
    make('lyria-studio', 'Scentora · Lyria 3 Clip 30秒配乐/歌曲 (AI Studio)', 'lyria_music', e.GEMINI_MUSIC_MODEL || 'lyria-3-clip-preview', 'GEMINI_MUSIC_API_KEY'),
    make('scentora-lyria-full', 'Scentora · Lyria 3.5 / 4 整首歌曲与配乐 (AI Studio)', 'lyria_music', e.GEMINI_MUSIC_LONG_MODEL || 'lyria-3.5', 'GEMINI_MUSIC_API_KEY'),
    make('vertex-lyria2', 'Vertex AI · Lyria 2 原创配乐 (GCP)', 'vertex_lyria', 'lyria-002', 'VERTEX_ACCESS_TOKEN', '', {
      gcpProject,
      gcpLocation,
    }),
  ];

  const useVertex = Boolean(gcpProject && (e.VERTEX_ACCESS_TOKEN || e.GOOGLE_APPLICATION_CREDENTIALS));
  const bindings: ModelConfiguration['bindings'] = {
    writer_script: useVertex ? 'vertex-gemini-pro' : 'gemini-pro-studio',
    director_conception: useVertex ? 'vertex-gemini-pro' : 'gemini-pro-studio',
    director_storyboard: useVertex ? 'vertex-gemini-pro' : 'gemini-flash-studio',
    shot_art_design: useVertex ? 'vertex-gemini-pro' : 'gemini-flash-studio',
    motion_graphics_code: useVertex ? 'vertex-gemini-pro' : 'gemini-flash-studio',
    continuity_review: useVertex ? 'vertex-gemini-pro' : 'gemini-flash-studio',
    ingredient_image: useVertex ? 'vertex-imagen4' : 'nanobanana-studio',
    shot_video: useVertex ? 'vertex-veo31' : 'scentora-gemini-omni',
    voice_narration: useVertex ? 'vertex-chirp3' : 'gemini-tts-studio',
    music_score: useVertex ? 'vertex-lyria2' : 'scentora-lyria-full',
    music_long: useVertex ? 'vertex-lyria2' : 'scentora-lyria-full',
  };

  return {
    profiles,
    bindings,
    externalMcp: {
      veoUrl: e.MCP_VEO_URL || '',
      nanobananaUrl: e.MCP_NANOBANANA_URL || '',
      lyriaUrl: e.MCP_LYRIA_URL || '',
      chirp3Url: e.MCP_CHIRP3_URL || '',
      avtoolUrl: e.MCP_AVTOOL_URL || '',
    },
  };
}

export function refreshCredentialsCache(profiles?: ModelProfile[]): void {
  if (profiles && !envSeededOnce) {
    seedEnvCredentials(profiles);
    envSeededOnce = true;
  }
  const rows = db.prepare('SELECT * FROM model_provider_secrets').all() as any[];
  secretCache.clear();
  for (const row of rows) {
    secretCache.set(String(row.profile_id), {
      profileId: String(row.profile_id),
      apiKey: decryptSecret(row.api_key_enc),
      apiKeyMask: String(row.api_key_mask || ''),
      baseUrl: String(row.base_url || ''),
      source: row.source === 'env_import' ? 'env_import' : 'online',
      updatedAt: String(row.updated_at),
    });
  }
}

export function seedEnvCredentials(profiles: ModelProfile[]): { imported: number } {
  let imported = 0;
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO model_provider_secrets (profile_id, api_key_enc, api_key_mask, base_url, source, updated_at)
     VALUES (?, ?, ?, ?, 'env_import', ?)
     ON CONFLICT(profile_id) DO NOTHING`,
  );
  for (const p of profiles) {
    const rawKey =
      (p.keyRef ? process.env[p.keyRef]?.trim() : '') ||
      (p.provider.startsWith('gemini_') || p.provider === 'veo_video' || p.provider === 'lyria_music'
        ? process.env.GEMINI_API_KEY?.trim() || ''
        : '');
    const rawUrl = p.urlRef ? process.env[p.urlRef]?.trim() || '' : '';
    if (!rawKey && !rawUrl) continue;
    let safeUrl = '';
    if (rawUrl) {
      try {
        safeUrl = validateBaseUrl(rawUrl);
      } catch {
        safeUrl = '';
      }
    }
    const res = stmt.run(p.id, rawKey ? encryptSecret(rawKey) : null, rawKey ? maskSecret(rawKey) : '', safeUrl, now);
    if (res.changes > 0) imported += 1;
  }
  refreshCredentialsCache();
  return { imported };
}

export function readModelConfiguration(): { version: number; configuration: ModelConfiguration } {
  let row = db.prepare('SELECT version, configuration FROM model_configuration WHERE id = 1').get() as any;
  if (!row) {
    const initial = validateModelConfiguration(defaultModelConfiguration());
    const now = new Date().toISOString();
    db.prepare('INSERT INTO model_configuration (id, version, configuration, updated_at) VALUES (1, 1, ?, ?)').run(
      JSON.stringify(initial),
      now,
    );
    db.prepare('INSERT OR IGNORE INTO model_configuration_history (version, configuration, created_at) VALUES (1, ?, ?)').run(
      JSON.stringify(initial),
      now,
    );
    row = { version: 1, configuration: JSON.stringify(initial) };
  }
  const parsed = JSON.parse(String(row.configuration)) as ModelConfiguration;
  if (!parsed.bindings.music_long) {
    parsed.bindings.music_long = parsed.bindings.music_score;
  }
  let migrated = false;
  for (const p of parsed.profiles) {
    if (p.model === 'gemini-2.5-pro') {
      p.model = 'gemini-3.8-flash';
      p.label = p.label.replace(/Gemini 2\.5 Pro/gi, 'Gemini 3.8 Flash');
      migrated = true;
    } else if (p.model === 'gemini-2.5-flash') {
      p.model = 'gemini-3.1-flash-lite';
      p.label = p.label.replace(/Gemini 2\.5 Flash/gi, 'Gemini 3.1 Flash Lite');
      migrated = true;
    } else if (p.id === 'scentora-gemini-omni' && p.model === 'gemini-omni-1.1-flash') {
      p.model = 'gemini-omni-1.2-flash';
      p.label = p.label.replace(/1\.1/g, '1.2');
      migrated = true;
    } else if (p.id === 'nanobanana-studio' && p.model === 'gemini-3.1-flash-lite-image') {
      p.model = 'gemini-3-pro-image';
      p.label = 'Scentora · Gemini 3 Pro Image 生图 (AI Studio)';
      migrated = true;
    }
  }
  if (
    parsed.bindings.shot_video === 'veo31-studio' &&
    parsed.profiles.some((p) => p.id === 'scentora-gemini-omni' && p.enabled)
  ) {
    parsed.bindings.shot_video = 'scentora-gemini-omni';
    migrated = true;
  }
  const configuration = validateModelConfiguration(parsed);
  if (migrated) {
    const now = new Date().toISOString();
    db.prepare('UPDATE model_configuration SET configuration = ?, updated_at = ? WHERE id = 1').run(
      JSON.stringify(configuration),
      now,
    );
    void cloudWriteDoc('studio_config', 'models', {
      version: Number(row.version),
      payload: JSON.stringify(configuration),
    });
  }
  refreshCredentialsCache(configuration.profiles);
  return { version: Number(row.version), configuration };
}

export function saveModelConfiguration(expectedVersion: number, rawConfig: unknown): {
  version: number;
  configuration: ModelConfiguration;
} {
  const configuration = validateModelConfiguration(rawConfig);
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
    throw new Error('INVALID_MODEL_VERSION');
  }
  const now = new Date().toISOString();
  const res = db
    .prepare('UPDATE model_configuration SET version = version + 1, configuration = ?, updated_at = ? WHERE id = 1 AND version = ?')
    .run(JSON.stringify(configuration), now, expectedVersion);
  if (!res.changes) throw new Error('MODEL_VERSION_CONFLICT');
  const next = db.prepare('SELECT version FROM model_configuration WHERE id = 1').get() as any;
  const version = Number(next.version);
  db.prepare('INSERT INTO model_configuration_history (version, configuration, created_at) VALUES (?, ?, ?)').run(
    version,
    JSON.stringify(configuration),
    now,
  );
  refreshCredentialsCache(configuration.profiles);
  void cloudWriteDoc('studio_config', 'models', { version, payload: JSON.stringify(configuration) });
  return { version, configuration };
}

const AI_STUDIO_SHARED_KEY_IDS = [
  'gemini-pro-studio',
  'gemini-flash-studio',
  'scentora-gemini-text',
  'scentora-gemini-lite',
  'nanobanana-studio',
  'veo31-studio',
  'scentora-gemini-omni',
  'gemini-tts-studio',
  'lyria-studio',
  'scentora-lyria-full',
];

function isAiStudioProvider(provider: ModelProvider): boolean {
  return !isVertexProvider(provider) && !isOpenAiCompatProvider(provider);
}

function findSharedAiStudioCredential(): CachedCredential | null {
  for (const id of AI_STUDIO_SHARED_KEY_IDS) {
    const c = secretCache.get(id);
    if (c?.apiKey?.trim()) return c;
  }
  return null;
}

export function resolveModelKey(p: ModelProfile): string {
  const cached = secretCache.get(p.id)?.apiKey?.trim();
  if (cached) return cached;
  if (p.keyRef && process.env[p.keyRef]?.trim()) return process.env[p.keyRef]!.trim();
  if (isAiStudioProvider(p.provider)) {
    const shared = findSharedAiStudioCredential();
    if (shared?.apiKey?.trim()) return shared.apiKey.trim();
    if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  }
  return '';
}

export function resolveModelUrl(p: ModelProfile): string {
  const cached = secretCache.get(p.id)?.baseUrl?.trim();
  if (cached) return cached;
  if (p.urlRef && process.env[p.urlRef]?.trim()) return process.env[p.urlRef]!.trim();
  if (p.id === 'deepseek-compat') return 'https://api.deepseek.com/v1';
  return '';
}

export function modelCredentialMeta(p: ModelProfile) {
  const cached = secretCache.get(p.id);
  const shared = !cached?.apiKey && isAiStudioProvider(p.provider) ? findSharedAiStudioCredential() : null;
  const envKey =
    (p.keyRef ? process.env[p.keyRef]?.trim() || '' : '') ||
    (isAiStudioProvider(p.provider) ? process.env.GEMINI_API_KEY?.trim() || '' : '');
  const envUrl = p.urlRef ? process.env[p.urlRef]?.trim() || '' : p.id === 'deepseek-compat' ? 'https://api.deepseek.com/v1' : '';
  const hasAdc = isVertexProvider(p.provider) && Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.GOOGLE_CLOUD_PROJECT);
  const effectiveKey = cached?.apiKey || shared?.apiKey || envKey;
  const keySource = cached?.apiKey ? cached.source : shared?.apiKey ? shared.source : envKey ? 'env' : hasAdc ? 'adc' : 'none';
  const urlSource = cached?.baseUrl ? cached.source : envUrl ? 'env' : 'none';
  const digest = createHash('sha256')
    .update(`${effectiveKey}|${cached?.baseUrl || envUrl}|${p.gcpProject || ''}|${p.gcpLocation || ''}`)
    .digest('hex')
    .slice(0, 16);

  return {
    onlineConfigured: Boolean(cached && (cached.apiKey || cached.baseUrl)),
    keyConfigured: Boolean(effectiveKey || (isVertexProvider(p.provider) && p.gcpProject)),
    keySource,
    keyMask: cached?.apiKeyMask || shared?.apiKeyMask || (envKey ? maskSecret(envKey) : ''),
    urlConfigured: !isOpenAiCompatProvider(p.provider) || Boolean(cached?.baseUrl || envUrl),
    urlSource,
    baseUrl: cached?.baseUrl || envUrl,
    credentialDigest: digest,
  };
}

export function saveProfileCredential(
  profileId: string,
  input: { apiKey?: string; clearKey?: boolean; baseUrl?: string; syncAllAiStudio?: boolean },
) {
  if (!profileId || profileId.length > 80) throw new Error('INVALID_MODEL_PROFILE');
  const existing = db.prepare('SELECT * FROM model_provider_secrets WHERE profile_id = ?').get(profileId) as any;
  let nextKeyEnc: string | null = existing?.api_key_enc ?? null;
  let nextKeyMask: string = existing?.api_key_mask ?? '';

  if (input.clearKey) {
    nextKeyEnc = null;
    nextKeyMask = '';
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const trimmed = input.apiKey.trim();
    if (trimmed.length > 4000) throw new Error('INVALID_MODEL_API_KEY');
    nextKeyEnc = encryptSecret(trimmed);
    nextKeyMask = maskSecret(trimmed);
  }

  let nextBaseUrl: string = existing?.base_url ?? '';
  if (typeof input.baseUrl === 'string') {
    nextBaseUrl = validateBaseUrl(input.baseUrl);
  }

  const now = new Date().toISOString();
  const upsertStmt = db.prepare(
    `INSERT INTO model_provider_secrets (profile_id, api_key_enc, api_key_mask, base_url, source, updated_at)
     VALUES (?, ?, ?, ?, 'online', ?)
     ON CONFLICT(profile_id) DO UPDATE SET
       api_key_enc = excluded.api_key_enc,
       api_key_mask = excluded.api_key_mask,
       base_url = excluded.base_url,
       source = 'online',
       updated_at = excluded.updated_at`,
  );
  upsertStmt.run(profileId, nextKeyEnc, nextKeyMask, nextBaseUrl, now);

  let syncedCount = 1;
  if (input.syncAllAiStudio && nextKeyEnc) {
    const { configuration } = readModelConfiguration();
    const targetProfiles = configuration.profiles.filter((p) => isAiStudioProvider(p.provider) && p.id !== profileId);
    for (const target of targetProfiles) {
      const prevRow = db.prepare('SELECT base_url FROM model_provider_secrets WHERE profile_id = ?').get(target.id) as any;
      upsertStmt.run(target.id, nextKeyEnc, nextKeyMask, nextBaseUrl || prevRow?.base_url || '', now);
      syncedCount += 1;
    }
  }

  refreshCredentialsCache();
  const allSecrets = db.prepare('SELECT profile_id, api_key_enc, api_key_mask, base_url, source, updated_at FROM model_provider_secrets').all();
  void cloudWriteDoc('studio_config', 'secrets', { payload: JSON.stringify(allSecrets) });
  return {
    profileId,
    keyConfigured: Boolean(nextKeyEnc),
    keyMask: nextKeyMask,
    baseUrl: nextBaseUrl,
    syncedCount,
    source: 'online' as const,
  };
}

export function clearProfileCredential(profileId: string) {
  db.prepare('DELETE FROM model_provider_secrets WHERE profile_id = ?').run(profileId);
  refreshCredentialsCache();
  const allSecrets = db.prepare('SELECT profile_id, api_key_enc, api_key_mask, base_url, source, updated_at FROM model_provider_secrets').all();
  void cloudWriteDoc('studio_config', 'secrets', { payload: JSON.stringify(allSecrets) });
  return { cleared: true, profileId };
}

export function connectionHash(p: ModelProfile, credDigest: string): string {
  return createHash('sha256')
    .update(JSON.stringify([p.provider, p.model, p.enabled, p.gcpProject, p.gcpLocation, credDigest]))
    .digest('hex');
}

export async function checkProfileConnection(profileId: string): Promise<{ ok: boolean; detail: string }> {
  const { configuration } = readModelConfiguration();
  const p = configuration.profiles.find((item) => item.id === profileId);
  if (!p) throw new Error('MODEL_PROFILE_NOT_FOUND');

  const meta = modelCredentialMeta(p);
  const key = resolveModelKey(p);
  const baseUrl = resolveModelUrl(p);

  let ok = false;
  let detail = '配置未启用，或缺少 API Key / 项目配置';

  if (!p.enabled) {
    detail = '该模型配置当前处于停用状态，请先勾选启用。';
  } else if (isVertexProvider(p.provider)) {
    const project = p.gcpProject || process.env.GOOGLE_CLOUD_PROJECT || '';
    const location = p.gcpLocation || process.env.GOOGLE_CLOUD_LOCATION || 'us-central1';
    if (!project) {
      detail = 'Vertex AI 模式需填写 GCP Project ID（例如 my-gcp-project）。';
    } else if (!key && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      detail = `已配置项目 ${project} (${location})，但未提供 Vertex Access Token 或 GOOGLE_APPLICATION_CREDENTIALS。`;
    } else if (key) {
      try {
        const endpoint =
          p.provider === 'vertex_tts'
            ? new URL('https://texttospeech.googleapis.com/v1/voices?languageCode=cmn-CN')
            : new URL(
                `https://${location}-aiplatform.googleapis.com/v1beta1/projects/${encodeURIComponent(project)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(p.model)}`,
              );
        const resp = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(10000),
        });
        ok = resp.ok;
        detail = ok
          ? `Vertex AI 连接与模型元数据核验通过 (${project} / ${location}，未计费生成)`
          : `Vertex AI 接口返回 HTTP ${resp.status}，请核对 Access Token 权限或模型在 ${location} 可用性`;
      } catch {
        detail = 'Vertex AI 网络请求失败或超时，请核对区域与凭证。';
      }
    } else {
      ok = true;
      detail = `已配置 GCP 项目 ${project} (${location}) 与本地 ADC 凭证文件，将在实际调用时鉴权。`;
    }
  } else if (isOpenAiCompatProvider(p.provider)) {
    if (!baseUrl) {
      detail = 'OpenAI 兼容网关需配置接口地址 (Base URL)，例如 https://api.deepseek.com/v1';
    } else {
      try {
        const clean = baseUrl.replace(/\/$/, '');
        const modelsUrl = new URL(clean + '/models');
        const headers: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};
        const resp = await fetch(modelsUrl, { headers, signal: AbortSignal.timeout(10000) });
        ok = resp.ok;
        if (ok) {
          const body = (await resp.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
          const ids = Array.isArray(body?.data) ? body.data.map((m) => m?.id).filter(Boolean) : [];
          if (ids.length && !ids.includes(p.model)) {
            ok = false;
            detail = `网关连通正常，但未找到模型「${p.model}」（可用示例：${ids.slice(0, 5).join('、')}）`;
          } else {
            detail = 'OpenAI 兼容网关连接与模型核验通过（未触发生成计费）';
          }
        } else {
          detail = `网关返回 HTTP ${resp.status}，请检查 API Key 与 Base URL`;
        }
      } catch {
        detail = '兼容网关连接失败或超时，请核对 Base URL 与网络可达性';
      }
    }
  } else {
    // Google AI Studio (Gemini / Nano Banana / Veo 3.1 / Gemini TTS / Lyria)
    if (!key) {
      detail = '尚未配置 Google AI Studio API Key，请点击「配置密钥/地址」输入并加密保存。';
    } else {
      try {
        const origin = baseUrl ? baseUrl.replace(/\/$/, '') : 'https://generativelanguage.googleapis.com';
        const url = new URL(`${origin}/v1beta/models/${encodeURIComponent(p.model)}`);
        const resp = await fetch(url, {
          headers: { 'x-goog-api-key': key },
          signal: AbortSignal.timeout(10000),
        });
        ok = resp.ok;
        detail = ok
          ? `Google AI Studio 模型「${p.model}」连接查询通过（未消耗生成额度）`
          : `Google AI Studio 查询返回 HTTP ${resp.status}，请核对 API Key 或模型名称（如 gemini-3.8-flash / gemini-3.1-flash-lite / veo-3.1-generate-preview）`;
      } catch {
        detail = '连接 Google AI Studio 超时或不可达，请检查网络或自定义代理 Base URL。';
      }
    }
  }

  const hash = connectionHash(p, meta.credentialDigest);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO model_connection_checks (profile_id, ok, detail, profile_hash, checked_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(profile_id) DO UPDATE SET
       ok = excluded.ok,
       detail = excluded.detail,
       profile_hash = excluded.profile_hash,
       checked_at = excluded.checked_at`,
  ).run(p.id, ok ? 1 : 0, detail, hash, now);

  return { ok, detail };
}

export async function discoverProfileModels(
  profileId: string,
  override?: { baseUrl?: string; apiKey?: string },
): Promise<{
  ok: boolean;
  models: string[];
  total: number;
  endpoint?: string;
  detail: string;
}> {
  const { configuration } = readModelConfiguration();
  const p = configuration.profiles.find((x) => x.id === profileId);
  if (!p) throw new Error('MODEL_PROFILE_NOT_FOUND');

  const key = override?.apiKey?.trim() || resolveModelKey(p);
  const rawBaseUrl = override?.baseUrl?.trim() || resolveModelUrl(p);
  const baseUrl = rawBaseUrl ? validateBaseUrl(rawBaseUrl) : '';

  if (isVertexProvider(p.provider)) {
    const curated = [
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'imagen-4.0-generate-001',
      'veo-3.1-generate-001',
      'lyria-002',
      'cmn-CN-Chirp3-HD-Aoede',
      'cmn-CN-Chirp3-HD-Charon',
      'cmn-CN-Chirp3-HD-Fenrir',
    ];
    return {
      ok: true,
      models: curated,
      total: curated.length,
      endpoint: 'Vertex AI Publisher Catalog',
      detail: `已加载 Vertex AI 常用模型列表（${curated.length} 项）`,
    };
  }

  if (isOpenAiCompatProvider(p.provider)) {
    if (!baseUrl) {
      return {
        ok: false,
        models: [],
        total: 0,
        detail: '请先在「配置密钥 / 地址」填写兼容网关 Base URL（如 http://your-host:port/v1）',
      };
    }
    const clean = baseUrl.replace(/\/$/, '');
    const modelsUrl = new URL(clean + '/models');
    try {
      const headers: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};
      const resp = await fetch(modelsUrl, { headers, signal: AbortSignal.timeout(12000) });
      if (!resp.ok) {
        return {
          ok: false,
          models: [],
          total: 0,
          endpoint: modelsUrl.toString(),
          detail: `远端网关返回 HTTP ${resp.status}（请检查 API Key 或 Base URL 是否正确）`,
        };
      }
      const body = (await resp.json().catch(() => ({}))) as any;
      const rawList = Array.isArray(body?.data)
        ? body.data
        : Array.isArray(body?.models)
          ? body.models
          : Array.isArray(body)
            ? body
            : [];
      const models = Array.from(
        new Set<string>(
          rawList
            .map((m: any) => (typeof m === 'string' ? m : String(m?.id || m?.name || '').trim()))
            .filter(Boolean),
        ),
      );
      return {
        ok: true,
        models,
        total: models.length,
        endpoint: modelsUrl.toString(),
        detail: models.length
          ? `已从网关拉取到 ${models.length} 个可用模型，点选即可自动填入`
          : '网关连通正常，但 /models 返回列表为空',
      };
    } catch (err) {
      return {
        ok: false,
        models: [],
        total: 0,
        endpoint: modelsUrl.toString(),
        detail: `连接网关失败：${err instanceof Error ? err.message : 'NETWORK_ERROR'}`,
      };
    }
  }

  // Google AI Studio (/v1beta/models)
  if (!key) {
    return {
      ok: false,
      models: [],
      total: 0,
      detail: '请先配置 Google AI Studio API Key，再拉取可用模型列表',
    };
  }
  const origin = baseUrl ? baseUrl.replace(/\/$/, '') : 'https://generativelanguage.googleapis.com';
  const url = new URL(`${origin}/v1beta/models?pageSize=200`);
  try {
    const resp = await fetch(url, {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      return {
        ok: false,
        models: [],
        total: 0,
        endpoint: url.origin + url.pathname,
        detail: `Google AI Studio 返回 HTTP ${resp.status}，请检查 API Key`,
      };
    }
    const body = (await resp.json().catch(() => ({}))) as { models?: Array<{ name?: string }> };
    const models = Array.from(
      new Set<string>(
        (body.models || [])
          .map((m) => String(m?.name || '').replace(/^models\//, '').trim())
          .filter(Boolean),
      ),
    );
    return {
      ok: true,
      models,
      total: models.length,
      endpoint: url.origin + url.pathname,
      detail: `已从 Google AI Studio 拉取到 ${models.length} 个可用模型，点选即可自动填入`,
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      total: 0,
      endpoint: url.origin + url.pathname,
      detail: `拉取失败：${err instanceof Error ? err.message : 'NETWORK_ERROR'}`,
    };
  }
}

export function getSelectedProfile(feature: ModelFeature): ModelProfile & { configurationVersion: number } {
  const { version, configuration } = readModelConfiguration();
  const profile = configuration.profiles.find((p) => p.id === configuration.bindings[feature]);
  if (!profile || !profile.enabled) throw new Error(`MODEL_DISABLED:${feature}`);
  return { ...profile, configurationVersion: version };
}

export function extractTokenUsage(raw: any): { input: number | null; output: number | null } {
  const u = raw?.usageMetadata || raw?.usage;
  const n = (v: any) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  return {
    input: n(u?.promptTokenCount ?? u?.prompt_tokens ?? u?.input_tokens),
    output: n(u?.candidatesTokenCount ?? u?.completion_tokens ?? u?.output_tokens),
  };
}

export function estimateCallCost(p: ModelProfile, usage: { input: number | null; output: number | null }): number | null {
  const hasTokenPrice = p.inputPrice !== null || p.outputPrice !== null;
  if (hasTokenPrice && ((p.inputPrice !== null && usage.input === null) || (p.outputPrice !== null && usage.output === null))) {
    return null;
  }
  if (!hasTokenPrice && p.callPrice === null) return null;
  return (
    (p.callPrice || 0) +
    ((p.inputPrice || 0) * (usage.input || 0)) / 1_000_000 +
    ((p.outputPrice || 0) * (usage.output || 0)) / 1_000_000
  );
}

export async function trackedModelCall<T>(
  feature: ModelFeature,
  p: ModelProfile & { configurationVersion?: number },
  fn: () => Promise<T>,
): Promise<T> {
  const id = randomUUID();
  const start = Date.now();
  const startedAt = new Date(start).toISOString();
  db.prepare(
    `INSERT INTO model_call_events
      (id, feature, profile_id, profile_label, provider, model, configuration_version, status, started_at, currency)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)`,
  ).run(id, feature, p.id, p.label, p.provider, p.model, p.configurationVersion || 1, startedAt, p.currency);

  try {
    const result = await fn();
    const usage = extractTokenUsage(result);
    const cost = estimateCallCost(p, usage);
    db.prepare(
      `UPDATE model_call_events
       SET status = 'success', finished_at = ?, duration_ms = ?, input_tokens = ?, output_tokens = ?, estimated_cost = ?
       WHERE id = ?`,
    ).run(new Date().toISOString(), Date.now() - start, usage.input, usage.output, cost, id);
    return result;
  } catch (err) {
    const status = (err as any)?.status;
    const code = Number.isInteger(status)
      ? `HTTP_${status}`
      : (err as any)?.code && /^[A-Z0-9_:-]{1,80}$/.test((err as any).code)
        ? String((err as any).code)
        : 'MODEL_CALL_FAILED';
    db.prepare(
      `UPDATE model_call_events
       SET status = 'failed', finished_at = ?, duration_ms = ?, error_code = ?
       WHERE id = ?`,
    ).run(new Date().toISOString(), Date.now() - start, code, id);
    throw err;
  }
}

export function getModelStatistics(days: number, feature?: string) {
  const safeDays = [1, 7, 30, 90].includes(days) ? days : 7;
  if (feature && !modelFeatures.some(([f]) => f === feature)) {
    throw new Error('INVALID_MODEL_FILTER');
  }
  const since = new Date(Date.now() - safeDays * 86400 * 1000).toISOString();
  const groups = db
    .prepare(
      `SELECT
        feature,
        profile_id,
        profile_label,
        provider,
        model,
        currency,
        COUNT(*) AS calls,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS successes,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failures,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running,
        ROUND(AVG(duration_ms)) AS average_ms,
        SUM(input_tokens) AS input_tokens,
        SUM(output_tokens) AS output_tokens,
        SUM(CASE WHEN input_tokens IS NULL OR output_tokens IS NULL THEN 1 ELSE 0 END) AS unknown_token_calls,
        SUM(estimated_cost) AS estimated_cost,
        SUM(CASE WHEN estimated_cost IS NULL THEN 1 ELSE 0 END) AS unknown_cost_calls
       FROM model_call_events
       WHERE started_at >= ? AND (? IS NULL OR feature = ?)
       GROUP BY feature, profile_id, profile_label, provider, model, currency
       ORDER BY calls DESC`,
    )
    .all(since, feature || null, feature || null);

  const recent = db
    .prepare(
      `SELECT id, feature, profile_label, provider, model, started_at, status, duration_ms, input_tokens, output_tokens, estimated_cost, currency, error_code
       FROM model_call_events
       WHERE started_at >= ? AND (? IS NULL OR feature = ?)
       ORDER BY started_at DESC LIMIT 30`,
    )
    .all(since, feature || null, feature || null);

  return {
    days: safeDays,
    coverage: '记录真实外部模型 API 请求；测试连接与本地工作室合成降级引擎不计入外部 Token 消耗。',
    groups,
    recent,
  };
}

export function getConfigurationHistory() {
  return db.prepare('SELECT version, created_at FROM model_configuration_history ORDER BY version DESC LIMIT 30').all();
}

export function readCreativeSkills(): { version: number; configuration: CreativeSkillsConfig } {
  let row = db.prepare('SELECT version, configuration FROM creative_skill_config WHERE id = 1').get() as any;
  if (!row) {
    const now = new Date().toISOString();
    const initial = validateCreativeSkills(defaultCreativeSkills);
    db.prepare('INSERT INTO creative_skill_config (id, version, configuration, updated_at) VALUES (1, 1, ?, ?)').run(
      JSON.stringify(initial),
      now,
    );
    row = { version: 1, configuration: JSON.stringify(initial) };
  }
  return {
    version: Number(row.version),
    configuration: validateCreativeSkills(JSON.parse(String(row.configuration))),
  };
}

export function saveCreativeSkills(expectedVersion: number, raw: unknown): {
  version: number;
  configuration: CreativeSkillsConfig;
} {
  const next = validateCreativeSkills(raw);
  if (!Number.isInteger(expectedVersion)) throw new Error('INVALID_CREATIVE_SKILLS');
  const current = db.prepare('SELECT version, configuration FROM creative_skill_config WHERE id = 1').get() as any;
  if (!current || Number(current.version) !== expectedVersion) {
    throw new Error('CREATIVE_SKILL_CONFLICT');
  }
  const now = new Date().toISOString();
  db.prepare('INSERT OR IGNORE INTO creative_skill_history (version, configuration, created_at) VALUES (?, ?, ?)').run(
    current.version,
    current.configuration,
    now,
  );
  const version = Number(current.version) + 1;
  db.prepare('UPDATE creative_skill_config SET version = ?, configuration = ?, updated_at = ? WHERE id = 1').run(
    version,
    JSON.stringify(next),
    now,
  );
  void cloudWriteDoc('studio_config', 'skills', { version, payload: JSON.stringify(next) });
  return { version, configuration: next };
}

export async function hydrateModelsAndSkillsFromCloud(): Promise<void> {
  const docs = await cloudReadCollection('studio_config');
  if (!docs.length) return;
  const now = new Date().toISOString();

  for (const { id, data } of docs) {
    if (id === 'models' && typeof data.payload === 'string') {
      try {
        const parsed = JSON.parse(data.payload) as ModelConfiguration;
        if (!parsed.bindings.music_long) parsed.bindings.music_long = parsed.bindings.music_score;
        const validated = validateModelConfiguration(parsed);
        const ver = Number(data.version) || 1;
        db.prepare(
          `INSERT INTO model_configuration (id, version, configuration, updated_at) VALUES (1, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET version = excluded.version, configuration = excluded.configuration, updated_at = excluded.updated_at`,
        ).run(ver, JSON.stringify(validated), now);
      } catch {
        // Ignore malformed cloud snapshot
      }
    } else if (id === 'secrets' && typeof data.payload === 'string') {
      try {
        const rows = JSON.parse(data.payload) as any[];
        const stmt = db.prepare(
          `INSERT INTO model_provider_secrets (profile_id, api_key_enc, api_key_mask, base_url, source, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(profile_id) DO UPDATE SET
             api_key_enc = excluded.api_key_enc,
             api_key_mask = excluded.api_key_mask,
             base_url = excluded.base_url,
             source = excluded.source,
             updated_at = excluded.updated_at`,
        );
        for (const r of rows) {
          if (r?.profile_id) {
            stmt.run(
              String(r.profile_id),
              r.api_key_enc ?? null,
              String(r.api_key_mask || ''),
              String(r.base_url || ''),
              r.source === 'env_import' ? 'env_import' : 'online',
              String(r.updated_at || now),
            );
          }
        }
        refreshCredentialsCache();
      } catch {
        // Ignore malformed cloud snapshot
      }
    } else if (id === 'skills' && typeof data.payload === 'string') {
      try {
        const validated = validateCreativeSkills(JSON.parse(data.payload));
        const ver = Number(data.version) || 1;
        db.prepare(
          `INSERT INTO creative_skill_config (id, version, configuration, updated_at) VALUES (1, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET version = excluded.version, configuration = excluded.configuration, updated_at = excluded.updated_at`,
        ).run(ver, JSON.stringify(validated), now);
      } catch {
        // Ignore malformed cloud snapshot
      }
    }
  }
}

export { providerCapability };
