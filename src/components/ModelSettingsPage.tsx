import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Terminal,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  isOpenAiCompatProvider,
  isVertexProvider,
  modelFeatures,
  modelProviders,
  profileKeyReferences,
  profileUrlReferences,
  providerCapability,
  providerLabels,
  type ModelCapability,
  type ModelConfiguration,
  type ModelProfile,
  type ModelProvider,
} from '../sharedProxy';
import { creativeStages, type CreativeSkillsConfig } from '../../shared/creativeSkills';
import { apiRequest } from '../api';

const sourceBadgeText = (src?: string) => {
  if (src === 'online') return '线上已加密配置';
  if (src === 'env_import') return '已从 Env 导入';
  if (src === 'env') return 'Env 环境变量回退';
  if (src === 'adc') return 'GCP ADC 凭证';
  return '待配置密钥';
};

export const ModelSettingsPage: React.FC<{ onConfigSaved?: () => void }> = ({ onConfigSaved }) => {
  const [subTab, setSubTab] = useState<'connections' | 'bindings' | 'skills' | 'statistics' | 'mcp'>('connections');
  const [capFilter, setCapFilter] = useState<'all' | ModelCapability>('all');
  const [config, setConfig] = useState<ModelConfiguration | null>(null);
  const [version, setVersion] = useState(1);
  const [availability, setAvailability] = useState<Record<string, any>>({});
  const [history, setHistory] = useState<Array<{ version: number; created_at: string }>>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkingId, setCheckingId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Per-profile online credential editor
  const [credOpenId, setCredOpenId] = useState('');
  const [credApiKey, setCredApiKey] = useState('');
  const [credBaseUrl, setCredBaseUrl] = useState('');

  // Add new custom profile modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newLabel, setNewLabel] = useState('自定义模型配置');
  const [newProvider, setNewProvider] = useState<ModelProvider>('gemini_text');
  const [newModelId, setNewModelId] = useState('gemini-3.8-flash');

  // Creative Skills state
  const [skillsConfig, setSkillsConfig] = useState<CreativeSkillsConfig | null>(null);
  const [skillsVersion, setSkillsVersion] = useState(1);
  const [skillsDirty, setSkillsDirty] = useState(false);

  // Telemetry state
  const [days, setDays] = useState('7');
  const [statFeature, setStatFeature] = useState('');
  const [stats, setStats] = useState<any>(null);

  // MCP interactive inspector state
  const [mcpInfo, setMcpInfo] = useState<any>(null);
  const [mcpTestOutput, setMcpTestOutput] = useState('');
  const [probingSlot, setProbingSlot] = useState('');
  const [externalMcpProbes, setExternalMcpProbes] = useState<
    Record<string, { ok: boolean; serverName?: string; latencyMs: number; tools: Array<{ name: string }>; error?: string }>
  >({});
  const [discoveringId, setDiscoveringId] = useState('');
  const [discoveredModels, setDiscoveredModels] = useState<
    Record<string, { ok: boolean; models: string[]; detail: string }>
  >({});

  const loadAll = async (silent = false) => {
    setBusy(true);
    setError('');
    try {
      const [mc, hist, sk, mcp] = await Promise.all([
        apiRequest('/api/model-config'),
        apiRequest('/api/model-config/history'),
        apiRequest('/api/creative-skills'),
        apiRequest('/api/mcp/info'),
      ]);
      setConfig(mc.configuration);
      setVersion(mc.version);
      setAvailability(mc.availability || {});
      setHistory(hist.items || []);
      setDirty(false);

      setSkillsConfig(sk.configuration);
      setSkillsVersion(sk.version);
      setSkillsDirty(false);

      setMcpInfo(mcp);
      if (!silent) {
        setNotice('已载入大模型配置中心。在线保存的 API Key 使用 AES-256-GCM 加密存储，全流程四阶工作台实时读取这里的接线。');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const loadStats = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest(`/api/model-config/statistics?days=${days}${statFeature ? '&feature=' + statFeature : ''}`);
      setStats(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (subTab === 'statistics') void loadStats();
  }, [subTab, days, statFeature]);

  const updateConfig = (next: ModelConfiguration) => {
    setConfig(next);
    setDirty(true);
  };

  const patchProfile = (id: string, patch: Partial<ModelProfile>) => {
    if (!config) return;
    updateConfig({
      ...config,
      profiles: config.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const saveConfig = async () => {
    if (!config) return;
    setBusy(true);
    setError('');
    try {
      const saved = await apiRequest('/api/model-config', {
        method: 'PUT',
        body: JSON.stringify({ expectedVersion: version, configuration: config }),
      });
      setConfig(saved.configuration);
      setVersion(saved.version);
      setDirty(false);
      const refreshed = await apiRequest('/api/model-config');
      setAvailability(refreshed.availability || {});
      const hist = await apiRequest('/api/model-config/history');
      setHistory(hist.items || []);
      setNotice(`模型配置 v${saved.version} 已保存，编剧/导演/制作/合成各环节立即按最新接线生效。`);
      onConfigSaved?.();
    } catch (e) {
      setError(`保存失败：${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const [credSyncAllAiStudio, setCredSyncAllAiStudio] = useState(true);

  const openCredDrawer = (p: ModelProfile) => {
    const av = availability[p.id] || {};
    setCredOpenId(p.id);
    setCredApiKey('');
    setCredBaseUrl(av.baseUrl || '');
    setCredSyncAllAiStudio(!isVertexProvider(p.provider) && !isOpenAiCompatProvider(p.provider));
    setError('');
  };

  const saveOnlineCredentials = async (p: ModelProfile) => {
    setBusy(true);
    setError('');
    try {
      const isAiStudio = !isVertexProvider(p.provider) && !isOpenAiCompatProvider(p.provider);
      const saved = await apiRequest(`/api/model-config/${encodeURIComponent(p.id)}/credentials`, {
        method: 'PUT',
        body: JSON.stringify({
          ...(credApiKey.trim() ? { apiKey: credApiKey.trim() } : {}),
          baseUrl: credBaseUrl.trim(),
          syncAllAiStudio: isAiStudio && credSyncAllAiStudio,
        }),
      });
      setCredOpenId('');
      setCredApiKey('');
      const refreshed = await apiRequest('/api/model-config');
      setAvailability(refreshed.availability || {});
      setNotice(
        saved?.syncedCount > 1
          ? `已加密保存并一键同步至全部 ${saved.syncedCount} 个 Google AI Studio 模型卡片（尾号 ${saved.keyMask || '已配置'}），立即生效。`
          : `已通过 AES-256-GCM 加密保存「${p.label}」的线上凭证，立即生效（明文不会回传浏览器）。`,
      );
      onConfigSaved?.();
    } catch (e) {
      setError(`凭证保存失败：${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const clearOnlineCredentials = async (p: ModelProfile) => {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/model-config/${encodeURIComponent(p.id)}/credentials`, { method: 'DELETE' });
      setCredOpenId('');
      setCredApiKey('');
      const refreshed = await apiRequest('/api/model-config');
      setAvailability(refreshed.availability || {});
      setNotice(`已清除「${p.label}」的线上加密凭证，已回退到服务端环境变量。`);
      onConfigSaved?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const syncEnvToDb = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest('/api/model-config/import-env', { method: 'POST' });
      await loadAll(true);
      setNotice(
        res.imported > 0
          ? `已将 ${res.imported} 项服务端环境变量凭证加密导入到线上数据库。`
          : '当前所有已配置的环境变量均已同步，无需重复导入。',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const testConnection = async (id: string) => {
    setCheckingId(id);
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/api/model-config/${encodeURIComponent(id)}/check`, { method: 'POST' });
      setAvailability((prev) => ({
        ...prev,
        [id]: { ...prev[id], check: { ok: res.ok, detail: res.detail, checked_at: new Date().toISOString() } },
      }));
      setNotice(res.detail);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setCheckingId('');
    }
  };

  const handleAddProfile = () => {
    if (!config || !newLabel.trim() || !newModelId.trim()) return;
    const id = `custom-${Date.now().toString(36)}`;
    const nextProfile: ModelProfile = {
      id,
      label: newLabel.trim(),
      provider: newProvider,
      model: newModelId.trim(),
      enabled: true,
      keyRef: profileKeyReferences(newProvider)[1] || '',
      urlRef: profileUrlReferences(newProvider)[1] || '',
      gcpLocation: isVertexProvider(newProvider) ? 'us-central1' : undefined,
      inputPrice: null,
      outputPrice: null,
      callPrice: null,
      currency: isOpenAiCompatProvider(newProvider) ? 'CNY' : 'USD',
    };
    updateConfig({ ...config, profiles: [nextProfile, ...config.profiles] });
    setShowNewModal(false);
    setNotice(`已新增配置「${nextProfile.label}」，请点击「保存模型配置」后配置密钥并测试连接。`);
  };

  const saveSkills = async () => {
    if (!skillsConfig) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest('/api/creative-skills', {
        method: 'PUT',
        body: JSON.stringify({ expectedVersion: skillsVersion, configuration: skillsConfig }),
      });
      setSkillsConfig(res.configuration);
      setSkillsVersion(res.version);
      setSkillsDirty(false);
      setNotice(`创作 Skill 配置 v${res.version} 已保存，新发起的编剧、导演、美术和审片任务立即采用。`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runMcpLiveProbe = async () => {
    setBusy(true);
    try {
      const rpc = await apiRequest('/api/mcp', {
        method: 'POST',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      });
      setMcpTestOutput(JSON.stringify(rpc, null, 2));
    } catch (e) {
      setMcpTestOutput(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const filteredProfiles =
    config?.profiles.filter((p) => capFilter === 'all' || providerCapability(p.provider) === capFilter) || [];

  const featureName = (fid: string) => modelFeatures.find(([id]) => id === fid)?.[1] || fid;

  return (
    <div className="stack-lg" id="model-settings-page">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="section-title">
              <Cpu size={18} color="var(--accent-amber)" />
              大模型、创作 Skill 与 MCP 配置中心
              <span className="badge badge-amber mono">v{version}</span>
            </h2>
            <p className="section-desc">
              同时兼容 Google AI Studio (Gemini / Nano Banana / Veo 3.1 / Lyria / TTS)、Google Cloud Vertex AI 与 OpenAI
              兼容网关（DeepSeek / GLM / Qwen-Image）。支持在线加密录入 API Key、一键连接核验及 10 项制片环节独立接线。
            </p>
          </div>
          <div className="row-wrap">
            {dirty && (
              <button id="btn-save-model-config" type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveConfig()}>
                <Save size={14} />
                保存模型配置
              </button>
            )}
            <button id="btn-add-model-profile" type="button" className="btn btn-secondary" disabled={busy} onClick={() => setShowNewModal(true)}>
              <Plus size={14} />
              新增模型配置
            </button>
            <button id="btn-sync-env-models" type="button" className="btn btn-ghost" disabled={busy || dirty} onClick={() => void syncEnvToDb()}>
              <Download size={14} />
              同步 Env 到线上
            </button>
            <button id="btn-reload-models" type="button" className="btn btn-ghost" disabled={busy} onClick={() => void loadAll()}>
              <RefreshCw size={14} />
              刷新
            </button>
          </div>
        </div>

        <div className="row-wrap" role="tablist" aria-label="模型与工具配置分类">
          {(
            [
              ['connections', '1. 模型连接与密钥'],
              ['bindings', '2. 制片功能接线 (11项)'],
              ['skills', '3. 创作 Skill 库'],
              ['statistics', '4. 调用统计与成本'],
              ['mcp', '5. MCP Server 与外部工具'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              id={`tab-models-${id}`}
              role="tab"
              aria-selected={subTab === id}
              className={`btn btn-sm ${subTab === id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {notice && (
          <div role="status" className="banner banner-info" style={{ marginTop: 12 }}>
            <Sparkles size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="banner banner-error" style={{ marginTop: 12 }}>
            <XCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* TAB 1: CONNECTIONS & ENCRYPTED CREDENTIALS */}
      {config && subTab === 'connections' && (
        <section className="stack-md">
          <div className="row-between">
            <div className="row-wrap">
              {(
                [
                  ['all', '全部通道'],
                  ['text', '文本 (编剧/导演/代码)'],
                  ['image', '图像 (Ingredients/关键帧)'],
                  ['video', '视频 (Veo 3.1 / Omni)'],
                  ['tts', '配音 (Gemini TTS / Chirp 3)'],
                  ['music', '配乐 (Lyria)'],
                ] as const
              ).map(([cid, cname]) => (
                <button
                  key={cid}
                  type="button"
                  className={`btn btn-sm ${capFilter === cid ? 'btn-secondary' : 'btn-ghost'}`}
                  onClick={() => setCapFilter(cid)}
                >
                  {cname}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              历史版本：{history.slice(0, 6).map((h) => `v${h.version}`).join(' · ') || 'v1'}
            </span>
          </div>

          <div className="grid-2">
            {filteredProfiles.map((p) => {
              const av = availability[p.id] || {};
              const isCredOpen = credOpenId === p.id;
              const vertex = isVertexProvider(p.provider);
              const openAi = isOpenAiCompatProvider(p.provider);

              return (
                <article key={p.id} className="panel stack-md" data-profile-id={p.id}>
                  <div className="row-between">
                    <div>
                      <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>{p.label}</h3>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{providerLabels[p.provider]}</span>
                    </div>
                    <label className="row-wrap" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={p.enabled}
                        onChange={(e) => patchProfile(p.id, { enabled: e.target.checked })}
                      />
                      启用
                    </label>
                  </div>

                  <div className="panel-inset row-wrap" style={{ padding: '8px 12px' }}>
                    <span className={`badge ${av.keyConfigured ? 'badge-jade' : 'badge-amber'}`}>
                      {sourceBadgeText(av.keySource)}
                      {av.keyMask ? ` (${av.keyMask})` : ''}
                    </span>
                    <span className="badge badge-neutral mono">{p.provider}</span>
                    {(openAi || av.baseUrl) && (
                      <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }} className="mono">
                        URL: {av.baseUrl || '未配置'}
                      </span>
                    )}
                  </div>

                  <div className="grid-2">
                    <label className="field-label">
                      配置显示名称
                      <input
                        className="input"
                        value={p.label}
                        maxLength={100}
                        onChange={(e) => patchProfile(p.id, { label: e.target.value })}
                      />
                    </label>
                    <label className="field-label">
                      实际模型 ID (Model Name)
                      <input
                        className="input mono"
                        value={p.model}
                        maxLength={160}
                        onChange={(e) => patchProfile(p.id, { model: e.target.value })}
                      />
                    </label>
                  </div>

                  {vertex && (
                    <div className="grid-2">
                      <label className="field-label">
                        GCP Project ID (Vertex AI 必填)
                        <input
                          className="input mono"
                          placeholder="my-vertex-project-id"
                          value={p.gcpProject || ''}
                          onChange={(e) => patchProfile(p.id, { gcpProject: e.target.value })}
                        />
                      </label>
                      <label className="field-label">
                        Vertex 区域 (Location)
                        <input
                          className="input mono"
                          placeholder="us-central1"
                          value={p.gcpLocation || 'us-central1'}
                          onChange={(e) => patchProfile(p.id, { gcpLocation: e.target.value })}
                        />
                      </label>
                    </div>
                  )}

                  {providerCapability(p.provider) === 'text' && (
                    <label className="field-label">
                      失败自动降级备用文本模型 (Fallback)
                      <select
                        className="select"
                        value={p.fallbackId || ''}
                        onChange={(e) => patchProfile(p.id, { fallbackId: e.target.value || undefined })}
                      >
                        <option value="">不启用备用模型</option>
                        {config.profiles
                          .filter(
                            (x) =>
                              x.id !== p.id &&
                              providerCapability(x.provider) === 'text' &&
                              x.enabled &&
                              !x.fallbackId,
                          )
                          .map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.label} ({x.model})
                            </option>
                          ))}
                      </select>
                    </label>
                  )}

                  {isCredOpen && (
                    <div className="panel-elevated stack-sm">
                      <div className="row-between">
                        <strong style={{ fontSize: 12.5, color: 'var(--accent-amber)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <KeyRound size={14} />
                          在线加密凭证配置 (AES-256-GCM 落盘)
                        </strong>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCredOpenId('')}>
                          收起
                        </button>
                      </div>
                      <label className="field-label">
                        {vertex ? 'Vertex OAuth Access Token (选填，若未配本地 ADC)' : 'API Key (留空则保留现有加密密钥)'}
                        <input
                          id={`input-apikey-${p.id}`}
                          type="password"
                          autoComplete="new-password"
                          className="input mono"
                          value={credApiKey}
                          placeholder={av.keyMask ? `当前已存 ${av.keyMask}，输入新密钥覆盖` : '粘贴 API Key...'}
                          onChange={(e) => setCredApiKey(e.target.value)}
                        />
                      </label>
                      {!vertex && (
                        <label className="field-label">
                          {openAi ? '兼容网关 Base URL (必填，如 https://api.deepseek.com/v1)' : '自定义代理 Base URL (选填，留空走 Google 官方地址)'}
                          <input
                            id={`input-baseurl-${p.id}`}
                            type="url"
                            className="input mono"
                            value={credBaseUrl}
                            placeholder={openAi ? 'https://api.deepseek.com/v1' : 'https://generativelanguage.googleapis.com'}
                            onChange={(e) => setCredBaseUrl(e.target.value)}
                          />
                        </label>
                      )}
                      {!vertex && !openAi && (
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 12.5,
                            color: 'var(--accent-jade)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            id={`chk-sync-all-aistudio-${p.id}`}
                            type="checkbox"
                            checked={credSyncAllAiStudio}
                            onChange={(e) => setCredSyncAllAiStudio(e.target.checked)}
                          />
                          同时同步此 Key 到全部 Google AI Studio 卡片（文本 / 生图 / Veo / Omni / TTS / Lyria）
                        </label>
                      )}
                      <div className="row-wrap">
                        <button
                          id={`btn-save-cred-${p.id}`}
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => void saveOnlineCredentials(p)}
                        >
                          <Save size={13} />
                          加密保存凭证
                        </button>
                        {av.onlineConfigured && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() => void clearOnlineCredentials(p)}
                          >
                            清除线上凭证 (回退 Env)
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <details>
                    <summary style={{ fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
                      环境变量回退引用与单价估算（选填）
                    </summary>
                    <div className="grid-2" style={{ marginTop: 10 }}>
                      <label className="field-label">
                        输入单价 / 百万 Token
                        <input
                          className="input mono"
                          type="number"
                          min="0"
                          step="any"
                          value={p.inputPrice ?? ''}
                          onChange={(e) => patchProfile(p.id, { inputPrice: e.target.value === '' ? null : Number(e.target.value) })}
                        />
                      </label>
                      <label className="field-label">
                        输出单价 / 百万 Token
                        <input
                          className="input mono"
                          type="number"
                          min="0"
                          step="any"
                          value={p.outputPrice ?? ''}
                          onChange={(e) => patchProfile(p.id, { outputPrice: e.target.value === '' ? null : Number(e.target.value) })}
                        />
                      </label>
                      <label className="field-label">
                        按次单价 (生图/视频/配乐)
                        <input
                          className="input mono"
                          type="number"
                          min="0"
                          step="any"
                          value={p.callPrice ?? ''}
                          onChange={(e) => patchProfile(p.id, { callPrice: e.target.value === '' ? null : Number(e.target.value) })}
                        />
                      </label>
                      <label className="field-label">
                        计价币种
                        <select
                          className="select"
                          value={p.currency}
                          onChange={(e) => patchProfile(p.id, { currency: e.target.value as 'CNY' | 'USD' })}
                        >
                          <option value="USD">USD</option>
                          <option value="CNY">CNY</option>
                        </select>
                      </label>
                    </div>
                  </details>

                  <div className="row-wrap">
                    <button
                      id={`btn-open-cred-${p.id}`}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => (isCredOpen ? setCredOpenId('') : openCredDrawer(p))}
                    >
                      <KeyRound size={13} />
                      配置密钥 / 地址
                    </button>
                    <button
                      id={`btn-discover-models-${p.id}`}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || discoveringId === p.id}
                      onClick={async () => {
                        setDiscoveringId(p.id);
                        try {
                          const res = await apiRequest(`/api/model-config/${encodeURIComponent(p.id)}/discover-models`, {
                            method: 'POST',
                            body: JSON.stringify(
                              isCredOpen
                                ? {
                                    baseUrl: credBaseUrl.trim() || undefined,
                                    apiKey: credApiKey.trim() || undefined,
                                  }
                                : {},
                            ),
                          });
                          setDiscoveredModels((prev) => ({ ...prev, [p.id]: res }));
                        } catch (e) {
                          setDiscoveredModels((prev) => ({
                            ...prev,
                            [p.id]: { ok: false, models: [], detail: (e as Error).message },
                          }));
                        } finally {
                          setDiscoveringId('');
                        }
                      }}
                    >
                      <PlugZap size={13} />
                      {discoveringId === p.id ? '拉取中…' : '拉取可用模型'}
                    </button>
                    <button
                      id={`btn-check-conn-${p.id}`}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || dirty || !p.enabled}
                      title={dirty ? '请先保存模型配置修改后再测试连接' : ''}
                      onClick={() => void testConnection(p.id)}
                    >
                      <PlugZap size={13} />
                      {checkingId === p.id ? '核验中…' : '测试连接'}
                    </button>
                    {dirty && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void saveConfig()}
                      >
                        <Save size={13} />
                        保存修改
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        updateConfig({
                          ...config,
                          profiles: [
                            ...config.profiles,
                            {
                              ...p,
                              id: `${p.id}-copy-${Date.now().toString(36).slice(-4)}`,
                              label: `${p.label} · 副本`,
                              fallbackId: undefined,
                            },
                          ],
                        })
                      }
                    >
                      <Plus size={12} />
                      复制
                    </button>
                  </div>

                  {discoveredModels[p.id] && (
                    <div className="panel-inset stack-sm" style={{ padding: '10px 12px' }}>
                      <div
                        style={{
                          fontSize: 12,
                          color: discoveredModels[p.id].ok ? 'var(--accent-jade)' : 'var(--accent-rose)',
                        }}
                      >
                        {discoveredModels[p.id].detail}
                      </div>
                      {discoveredModels[p.id].models.length > 0 && (
                        <label className="field-label" style={{ marginBottom: 0 }}>
                          选择远端可用模型（选中后自动填入上方 Model Name，点「保存修改」生效）
                          <select
                            id={`select-discovered-${p.id}`}
                            className="select mono"
                            value={discoveredModels[p.id].models.includes(p.model) ? p.model : ''}
                            onChange={(e) => {
                              if (e.target.value) patchProfile(p.id, { model: e.target.value });
                            }}
                          >
                            <option value="">-- 从 {discoveredModels[p.id].models.length} 个远端模型中选择 --</option>
                            {discoveredModels[p.id].models.map((mid) => (
                              <option key={mid} value={mid}>
                                {mid}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}

                  {av.check && (
                    <div className={`banner ${av.check.ok ? 'banner-ok' : 'banner-error'}`}>
                      {av.check.ok ? <CheckCircle2 size={15} style={{ flexShrink: 0 }} /> : <XCircle size={15} style={{ flexShrink: 0 }} />}
                      <span>{av.check.detail}</span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 2: 10 FILMMAKING CAPABILITY BINDINGS */}
      {config && subTab === 'bindings' && (
        <section className="panel stack-md">
          <div>
            <h3 className="section-title">全流程 10 项制片能力模型接线表</h3>
            <p className="section-desc">
              编剧、导演构思、自动拆镜、美术提示词、24fps 动态图形代码、连续性审片、Flow Ingredients 生图、Veo 3.1
              视频、TTS 配音与 Lyria 配乐均实时按以下绑定调用。若对应模型尚未配置密钥，系统会自动平滑降级至本地确定性工作室合成引擎并明确标注来源。
            </p>
          </div>
          <div className="grid-2">
            {modelFeatures.map(([fid, fname, fcap]) => {
              const boundId = config.bindings[fid];
              const av = availability[boundId] || {};
              return (
                <div key={fid} className="panel-inset stack-sm">
                  <div className="row-between">
                    <strong style={{ fontSize: 13 }}>{fname}</strong>
                    <span className={`badge ${av.keyConfigured ? 'badge-jade' : 'badge-neutral'}`}>
                      {av.keyConfigured ? '在线模型已就绪' : '未配密钥 · 本地引擎兜底'}
                    </span>
                  </div>
                  <select
                    id={`select-binding-${fid}`}
                    className="select"
                    value={boundId}
                    onChange={(e) =>
                      updateConfig({
                        ...config,
                        bindings: { ...config.bindings, [fid]: e.target.value },
                      })
                    }
                  >
                    {config.profiles
                      .filter((p) => providerCapability(p.provider) === fcap)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} · {p.model} {p.enabled ? '' : '(已停用)'}
                        </option>
                      ))}
                  </select>
                </div>
              );
            })}
          </div>
          <div className="row-wrap">
            <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void saveConfig()}>
              <Save size={14} />
              保存功能接线配置
            </button>
          </div>
        </section>
      )}

      {/* TAB 3: CREATIVE SKILLS */}
      {skillsConfig && subTab === 'skills' && (
        <section className="stack-md">
          <div className="panel stack-md">
            <div className="row-between">
              <div>
                <h3 className="section-title">五阶电影创作 Skill 绑定与指令库 (v{skillsVersion})</h3>
                <p className="section-desc">
                  参考 Scentora 创作 Skill 机制扩展至编剧、Google Flow 导演、首尾帧美术、24fps 矢量动画与连续性审片五阶段。支持直接导入
                  <code className="mono"> SKILL.md </code> 文件。
                </p>
              </div>
              <div className="row-wrap">
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={13} />
                  导入 SKILL.md
                  <input
                    type="file"
                    accept=".md,.txt"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const text = await file.text();
                      if (!text.trim()) return;
                      setSkillsConfig({
                        ...skillsConfig,
                        skills: [
                          {
                            id: `skill-${Date.now().toString(36)}`,
                            name: file.name.replace(/\.md$/i, ''),
                            enabled: true,
                            source: '',
                            instructions: text.slice(0, 15000),
                          },
                          ...skillsConfig.skills,
                        ],
                      });
                      setSkillsDirty(true);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setSkillsConfig({
                      ...skillsConfig,
                      skills: [
                        {
                          id: `skill-${Date.now().toString(36)}`,
                          name: '自定义电影创作 Skill',
                          enabled: true,
                          source: '',
                          instructions: '在此编写导演镜头调度、色彩约束与叙事审美规范。',
                        },
                        ...skillsConfig.skills,
                      ],
                    });
                    setSkillsDirty(true);
                  }}
                >
                  <Plus size={13} />
                  新增 Skill
                </button>
                <button
                  id="btn-save-skills"
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || !skillsDirty}
                  onClick={() => void saveSkills()}
                >
                  <Save size={13} />
                  保存 Skill 配置
                </button>
              </div>
            </div>

            <div className="grid-3">
              {creativeStages.map(([sid, sname]) => (
                <label key={sid} className="field-label">
                  {sname}
                  <select
                    className="select"
                    value={skillsConfig.bindings[sid]}
                    onChange={(e) => {
                      setSkillsConfig({
                        ...skillsConfig,
                        bindings: { ...skillsConfig.bindings, [sid]: e.target.value },
                      });
                      setSkillsDirty(true);
                    }}
                  >
                    <option value="">不附加 Skill</option>
                    {skillsConfig.skills
                      .filter((s) => s.enabled)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
            </div>
          </div>

          <div className="grid-2">
            {skillsConfig.skills.map((sk, idx) => (
              <div key={sk.id} className="panel stack-sm">
                <div className="row-between">
                  <input
                    className="input"
                    style={{ fontWeight: 700, maxWidth: 280 }}
                    value={sk.name}
                    onChange={(e) => {
                      const next = [...skillsConfig.skills];
                      next[idx] = { ...sk, name: e.target.value };
                      setSkillsConfig({ ...skillsConfig, skills: next });
                      setSkillsDirty(true);
                    }}
                  />
                  <label className="row-wrap" style={{ fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={sk.enabled}
                      onChange={(e) => {
                        const next = [...skillsConfig.skills];
                        next[idx] = { ...sk, enabled: e.target.checked };
                        setSkillsConfig({ ...skillsConfig, skills: next });
                        setSkillsDirty(true);
                      }}
                    />
                    启用
                  </label>
                </div>
                <textarea
                  className="textarea"
                  rows={5}
                  value={sk.instructions}
                  onChange={(e) => {
                    const next = [...skillsConfig.skills];
                    next[idx] = { ...sk, instructions: e.target.value };
                    setSkillsConfig({ ...skillsConfig, skills: next });
                    setSkillsDirty(true);
                  }}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 4: CALL TELEMETRY */}
      {subTab === 'statistics' && (
        <section className="panel stack-md">
          <div className="row-wrap">
            <label className="field-label" style={{ width: 150 }}>
              统计周期
              <select className="select" value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="1">最近 1 天</option>
                <option value="7">最近 7 天</option>
                <option value="30">最近 30 天</option>
                <option value="90">最近 90 天</option>
              </select>
            </label>
            <label className="field-label" style={{ width: 260 }}>
              按制片环节筛选
              <select className="select" value={statFeature} onChange={(e) => setStatFeature(e.target.value)}>
                <option value="">全部制片功能</option>
                {modelFeatures.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-secondary" style={{ marginTop: 18 }} onClick={() => void loadStats()}>
              <BarChart3 size={14} />
              刷新统计
            </button>
          </div>

          {stats && (
            <>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{stats.coverage}</p>
              {stats.groups?.length ? (
                <div className="grid-3">
                  {stats.groups.map((g: any, i: number) => (
                    <div key={i} className="panel-inset stack-sm">
                      <strong>{featureName(g.feature)}</strong>
                      <span className="mono" style={{ fontSize: 12, color: 'var(--accent-amber)' }}>
                        {g.profile_label} · {g.model}
                      </span>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                        调用 {g.calls} 次（成功 {g.successes} / 失败 {g.failures}） · 平均耗时{' '}
                        {g.average_ms ? `${(g.average_ms / 1000).toFixed(1)}s` : '-'}
                      </div>
                      <div className="mono" style={{ fontSize: 12 }}>
                        Tokens: {g.input_tokens ?? '-'} in / {g.output_tokens ?? '-'} out
                      </div>
                      <div className="mono" style={{ fontSize: 12, color: 'var(--accent-jade)' }}>
                        估算成本: {g.estimated_cost !== null ? `${Number(g.estimated_cost).toFixed(4)} ${g.currency}` : '未设置单价'}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="panel-inset" style={{ color: 'var(--text-muted)' }}>
                  当前周期内暂无外部 API 调用记录（连接核验与本地工作室引擎渲染不产生外部计费调用）。
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB 5: MCP SERVER & EXTERNAL GENMEDIA BRIDGE */}
      {config && subTab === 'mcp' && (
        <section className="grid-2">
          <div className="panel stack-md">
            <div>
              <h3 className="section-title">
                <Terminal size={17} color="var(--accent-amber)" />
                内置 FlowStage GenMedia MCP Server
              </h3>
              <p className="section-desc">
                FlowStage 原生暴露 Streamable HTTP (<code className="mono">POST /api/mcp</code>) 与命令行 Stdio (
                <code className="mono">npm run mcp:stdio</code>) 双协议 MCP Server，对齐 Google Cloud{' '}
                <code className="mono">mcp-genmedia</code> 工具规范，支持 Claude Desktop、Gemini CLI 与 Antigravity 直接编排全套制片流程。
              </p>
            </div>

            <div className="panel-inset stack-sm">
              <strong style={{ fontSize: 12.5 }}>客户端接入配置 (mcp_config.json)</strong>
              <pre className="mono" style={{ fontSize: 11.5, overflowX: 'auto', margin: 0, color: 'var(--text-secondary)' }}>
                {JSON.stringify(
                  {
                    mcpServers: {
                      'flowstage-studio': {
                        command: 'node',
                        args: ['--import', 'tsx', 'mcp/stdio.ts'],
                      },
                    },
                  },
                  null,
                  2,
                )}
              </pre>
            </div>

            <div className="row-between">
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                已注册 MCP 工具 ({mcpInfo?.tools?.length || 11} 项)
              </span>
              <button id="btn-probe-mcp" type="button" className="btn btn-secondary btn-sm" onClick={() => void runMcpLiveProbe()}>
                <PlugZap size={13} />
                在线发送 JSON-RPC tools/list
              </button>
            </div>

            <div className="stack-sm" style={{ maxHeight: 260, overflowY: 'auto' }}>
              {(mcpInfo?.tools || []).map((t: any) => (
                <div key={t.name} className="panel-inset" style={{ padding: '8px 12px' }}>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--accent-amber)', fontWeight: 600 }}>
                    {t.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.description}</div>
                </div>
              ))}
            </div>

            {mcpTestOutput && (
              <pre
                className="panel-inset mono"
                style={{ fontSize: 11, maxHeight: 200, overflow: 'auto', color: 'var(--accent-jade)' }}
              >
                {mcpTestOutput}
              </pre>
            )}
          </div>

          <div className="panel stack-md">
            <div>
              <h3 className="section-title">外部 Google Cloud mcp-genmedia / HTTP MCP 客户端（已接线）</h3>
              <p className="section-desc">
                支持对接 Google 官方 <code className="mono">mcp-genmedia</code>（<code className="mono">mcp-veo-go</code>、
                <code className="mono">mcp-nanobanana-go</code>、<code className="mono">mcp-lyria-go</code>、
                <code className="mono">mcp-chirp3-go</code>）或任意本地/云端 Streamable HTTP MCP 桥接服务。配置并保存后，FlowStage 在生成图像、视频、配音与配乐时会
                <strong>优先通过 MCP Client 发起 tools/call</strong>，若外部 MCP 不可用再自动回退至已配置的直连 API 或本地引擎。
              </p>
            </div>

            {(
              [
                ['veoUrl', 'mcp-veo-go / 自定义视频 MCP (Veo 3.1 / Flow 视频生成 URL)'],
                ['nanobananaUrl', 'mcp-nanobanana-go / 自定义生图 MCP (Nano Banana 图像服务 URL)'],
                ['lyriaUrl', 'mcp-lyria-go / 自定义配乐 MCP (Lyria 音乐生成服务 URL)'],
                ['chirp3Url', 'mcp-chirp3-go / 自定义配音 MCP (Chirp 3 HD 配音服务 URL)'],
                ['avtoolUrl', 'mcp-avtool-go / 自定义合成 MCP (FFmpeg 合成服务 URL)'],
              ] as const
            ).map(([key, label]) => {
              const urlVal = config.externalMcp?.[key] || '';
              const probe = externalMcpProbes[key];
              return (
                <div key={key} className="panel-inset stack-sm" style={{ padding: '10px 12px' }}>
                  <label className="field-label" style={{ marginBottom: 0 }}>
                    {label}
                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      <input
                        id={`input-ext-mcp-${key}`}
                        className="input mono"
                        style={{ flex: 1 }}
                        placeholder="https://your-mcp-host/mcp 或 http://127.0.0.1:8090/mcp"
                        value={urlVal}
                        onChange={(e) =>
                          updateConfig({
                            ...config,
                            externalMcp: { ...(config.externalMcp || {}), [key]: e.target.value },
                          })
                        }
                      />
                      <button
                        id={`btn-probe-ext-mcp-${key}`}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!urlVal.trim() || probingSlot === key}
                        onClick={async () => {
                          setProbingSlot(key);
                          try {
                            const res = await apiRequest('/api/mcp/probe-external', {
                              method: 'POST',
                              body: JSON.stringify({ url: urlVal.trim() }),
                            });
                            setExternalMcpProbes((prev) => ({ ...prev, [key]: res }));
                          } catch (e) {
                            setExternalMcpProbes((prev) => ({
                              ...prev,
                              [key]: { ok: false, latencyMs: 0, tools: [], error: (e as Error).message },
                            }));
                          } finally {
                            setProbingSlot('');
                          }
                        }}
                      >
                        <PlugZap size={13} />
                        {probingSlot === key ? '探测中…' : '探测连接'}
                      </button>
                    </div>
                  </label>
                  {probe && (
                    <div style={{ fontSize: 11.5 }}>
                      {probe.ok ? (
                        <div className="stack-sm">
                          <span style={{ color: 'var(--accent-jade)' }}>
                            已连接 {probe.serverName || 'MCP Server'} · 发现 {probe.tools.length} 个工具 ({probe.latencyMs}ms)
                          </span>
                          {probe.tools.length > 0 && (
                            <div className="row-wrap" style={{ gap: 4 }}>
                              {probe.tools.slice(0, 6).map((t) => (
                                <span key={t.name} className="badge badge-neutral mono" style={{ fontSize: 10.5 }}>
                                  {t.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--accent-rose)' }}>探测失败：{probe.error || '无法连接'}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void saveConfig()}>
              <Save size={14} />
              保存外部 MCP 端点
            </button>
          </div>
        </section>
      )}

      {/* ADD NEW CUSTOM PROFILE MODAL */}
      {showNewModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="新增自定义模型配置">
          <div className="modal-card stack-md">
            <h3 className="section-title">新增自定义大模型配置</h3>
            <label className="field-label">
              配置名称
              <input className="input" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
            </label>
            <label className="field-label">
              服务提供方 / 协议栈
              <select
                className="select"
                value={newProvider}
                onChange={(e) => {
                  const p = e.target.value as ModelProvider;
                  setNewProvider(p);
                  if (p === 'openai_text') setNewModelId('deepseek-chat');
                  else if (p.includes('veo')) setNewModelId('veo-3.1-generate-preview');
                  else if (p.includes('image')) setNewModelId('gemini-3.1-flash-lite-image');
                  else if (p.includes('tts')) setNewModelId('gemini-2.5-flash-preview-tts');
                  else if (p.includes('lyria')) setNewModelId('lyria-3-clip-preview');
                  else setNewModelId('gemini-3.8-flash');
                }}
              >
                {modelProviders.map((id) => (
                  <option key={id} value={id}>
                    {providerLabels[id]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              模型标识符 (Model ID)
              <input className="input mono" value={newModelId} onChange={(e) => setNewModelId(e.target.value)} />
            </label>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setShowNewModal(false)}>
                取消
              </button>
              <button id="btn-confirm-add-profile" type="button" className="btn btn-primary" onClick={handleAddProfile}>
                添加配置
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
