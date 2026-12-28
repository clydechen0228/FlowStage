import React, { useState } from 'react';
import { CopyPlus, Download, Image as ImageIcon, Link2, Plus, Save, Sparkles, Trash2, Users } from 'lucide-react';
import type { GlobalAssetRecord, StudioProject } from '../sharedProxy';

const KIND_LABELS: Record<GlobalAssetRecord['kind'], string> = {
  character: '角色 Character',
  prop: '道具 Prop',
  location: '场景 Location',
  style: '视觉母题 Style',
};

const VOICE_OPTIONS = [
  { id: '', label: '未绑定声线' },
  { id: 'Fenrir', label: 'Fenrir · 冷峻青年男声（主角）' },
  { id: 'Orus', label: 'Orus · 沧桑厚重武将男声' },
  { id: 'Charon', label: 'Charon · 沉稳磁性史诗旁白' },
  { id: 'Puck', label: 'Puck · 灵动/反派青年男声' },
  { id: 'Aoede', label: 'Aoede · 清亮自然女声' },
  { id: 'Kore', label: 'Kore · 坚毅果敢女声' },
  { id: 'Leda', label: 'Leda · 温润知性女声' },
  { id: 'Zephyr', label: 'Zephyr · 轻快清澈声线' },
];

export const GlobalAssetVault: React.FC<{
  assets: GlobalAssetRecord[];
  currentProject: StudioProject | null;
  busy: boolean;
  onSaveAsset: (asset: GlobalAssetRecord) => Promise<void>;
  onDeleteAsset: (id: string) => Promise<void>;
  onGeneratePortrait: (id: string) => Promise<void>;
  onCreateVariant: (parentId: string, variantLabel: string) => Promise<void>;
  onImportFromCurrentProject: () => Promise<void>;
  onBindToCurrentProject: (assetId: string) => Promise<void>;
}> = ({
  assets,
  currentProject,
  busy,
  onSaveAsset,
  onDeleteAsset,
  onGeneratePortrait,
  onCreateVariant,
  onImportFromCurrentProject,
  onBindToCurrentProject,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | GlobalAssetRecord['kind']>('all');
  const [drafts, setDrafts] = useState<Record<string, GlobalAssetRecord>>({});
  const [workingId, setWorkingId] = useState('');

  const filtered = filterKind === 'all' ? assets : assets.filter((a) => a.kind === filterKind);
  const boundGlobalIds = new Set((currentProject?.screenplay.ingredients || []).map((i) => i.globalAssetId).filter(Boolean));

  const getDraft = (a: GlobalAssetRecord) => drafts[a.id] || a;
  const patchDraft = (a: GlobalAssetRecord, patch: Partial<GlobalAssetRecord>) => {
    setDrafts((prev) => ({ ...prev, [a.id]: { ...(prev[a.id] || a), ...patch } }));
  };

  const handleAddBlank = async () => {
    const now = new Date().toISOString();
    await onSaveAsset({
      id: '',
      seriesId: currentProject?.seriesId,
      seriesTitle: currentProject?.seriesTitle || currentProject?.title,
      kind: filterKind === 'all' ? 'character' : filterKind,
      name: '新全局资产',
      variantLabel: '基础定妆',
      voiceId: filterKind === 'character' || filterKind === 'all' ? 'Fenrir' : undefined,
      summary: '填写该角色、道具或场景的核心设定特征',
      visualPrompt:
        'Authentic East Asian Chinese person, natural Chinese facial features, black hair, cinematic portrait, 35mm lens, moody film lighting',
      continuityRules: '跨集保持面孔、发型、服饰材质与主光源一致',
      sourceEpisode: currentProject ? `第${currentProject.episodeNumber || 1}集新增` : '全局新建',
      createdAt: now,
      updatedAt: now,
    });
  };

  return (
    <div className="stack-lg" id="stage-global-assets">
      <section className="panel stack-md">
        <div className="row-between">
          <div>
            <h2 className="section-title">
              <Users size={18} color="var(--accent-amber)" />
              全局资产库 · 跨集人物定妆、道具、场景与剧情演变版本 ({assets.length})
            </h2>
            <p className="section-desc">
              一次定妆永久存入 Cloudflare R2，全剧所有集数直接引用同一资产与固定声线；剧情推进需要换装、负伤或升级装备时，点击「+ 剧情演变版」即可在<strong>锁定同一张脸</strong>的前提下增补新版本供对应集数调用。
            </p>
          </div>
          <div className="row-wrap">
            {currentProject && (
              <button
                id="btn-import-project-assets"
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void onImportFromCurrentProject()}
              >
                <Download size={14} />
                收录当前剧集设定进全局库
              </button>
            )}
            <button
              id="btn-add-global-asset"
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => void handleAddBlank()}
            >
              <Plus size={14} />
              新增全局资产
            </button>
          </div>
        </div>

        <div className="row-wrap">
          {(['all', 'character', 'prop', 'location', 'style'] as const).map((k) => {
            const count = k === 'all' ? assets.length : assets.filter((a) => a.kind === k).length;
            return (
              <button
                key={k}
                type="button"
                className={`btn btn-sm ${filterKind === k ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setFilterKind(k)}
              >
                {k === 'all' ? '全部资产' : KIND_LABELS[k]} ({count})
              </button>
            );
          })}
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="panel stack-sm" style={{ textAlign: 'center', padding: 36 }}>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            全局资产库暂无此类资产。你可以点击上方「收录当前剧集设定进全局库」把现有角色与道具一键入库，或点击「新增全局资产」。
          </p>
        </section>
      ) : (
        <div className="grid-2">
          {filtered.map((asset) => {
            const d = getDraft(asset);
            const isBound = boundGlobalIds.has(asset.id);
            const isDirty = Boolean(drafts[asset.id]);
            return (
              <article key={asset.id} className="panel stack-sm">
                <div className="row-between">
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <select
                      className="select"
                      style={{ width: 132, padding: '4px 8px', fontSize: 12 }}
                      value={d.kind}
                      onChange={(e) => patchDraft(asset, { kind: e.target.value as GlobalAssetRecord['kind'] })}
                    >
                      {Object.entries(KIND_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <span className={`badge ${d.parentAssetId ? 'badge-amber' : 'badge-neutral'}`}>
                      {d.variantLabel || '基础定妆'}
                    </span>
                    {d.parentAssetId && (
                      <span className="badge badge-jade" title="生成新定妆图时会自动引用母体角色定妆照锁定同一张脸">
                        母体锁脸演变
                      </span>
                    )}
                    {isBound && <span className="badge badge-jade">当前集已引用</span>}
                  </div>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    {currentProject && (
                      <button
                        type="button"
                        className={`btn btn-sm ${isBound ? 'btn-secondary' : 'btn-primary'}`}
                        disabled={busy}
                        onClick={() => void onBindToCurrentProject(asset.id)}
                      >
                        <Link2 size={13} />
                        {isBound ? '同步到当前集' : '引用到当前集'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label="删除全局资产"
                      onClick={() => void onDeleteAsset(asset.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {asset.artifactId && (
                  <div className="monitor-frame" style={{ maxHeight: 200 }}>
                    <img src={`/api/media/${asset.artifactId}`} alt={`${asset.name} · ${asset.variantLabel}`} loading="lazy" />
                  </div>
                )}

                <div className="grid-2">
                  <label className="field-label">
                    资产名称（角色/道具/场景名）
                    <input
                      className="input"
                      style={{ fontWeight: 700 }}
                      value={d.name}
                      onChange={(e) => patchDraft(asset, { name: e.target.value })}
                    />
                  </label>
                  <label className="field-label">
                    剧情状态版本标签
                    <input
                      className="input"
                      value={d.variantLabel}
                      placeholder="例：基础定妆 / 第2集·战损版"
                      onChange={(e) => patchDraft(asset, { variantLabel: e.target.value })}
                    />
                  </label>
                </div>

                {d.kind === 'character' && (
                  <label className="field-label">
                    角色全局固定配音声线（跨集自动同步，绝不串音）
                    <select
                      className="select"
                      value={d.voiceId || ''}
                      onChange={(e) => patchDraft(asset, { voiceId: e.target.value || undefined })}
                    >
                      {VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <input
                  className="input"
                  value={d.summary}
                  placeholder="核心特征与剧情变化概述"
                  onChange={(e) => patchDraft(asset, { summary: e.target.value })}
                />

                <label className="field-label">
                  Nano Banana / Veo 视觉锚点 Prompt
                  <textarea
                    className="textarea mono"
                    style={{ fontSize: 12 }}
                    rows={2}
                    value={d.visualPrompt}
                    onChange={(e) => patchDraft(asset, { visualPrompt: e.target.value })}
                  />
                </label>

                <label className="field-label">
                  跨镜头与跨集连续性约束
                  <input
                    className="input"
                    style={{ fontSize: 12 }}
                    value={d.continuityRules}
                    onChange={(e) => patchDraft(asset, { continuityRules: e.target.value })}
                  />
                </label>

                <div className="row-between" style={{ paddingTop: 4 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || workingId === asset.id}
                      onClick={async () => {
                        setWorkingId(asset.id);
                        try {
                          if (isDirty) {
                            await onSaveAsset(d);
                            setDrafts((prev) => {
                              const next = { ...prev };
                              delete next[asset.id];
                              return next;
                            });
                          }
                          await onGeneratePortrait(asset.id);
                        } finally {
                          setWorkingId('');
                        }
                      }}
                    >
                      <ImageIcon size={13} />
                      {workingId === asset.id ? '生成中…' : asset.artifactId ? '重做全局定妆照' : '生成全局定妆照'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => {
                        const label = window.prompt(
                          `为「${d.name}」增补一个剧情演变版本（将自动锁脸继承母体定妆照与声线）：`,
                          currentProject ? `第${currentProject.episodeNumber || 1}集·战损换装版` : '剧情演变版',
                        );
                        if (label && label.trim()) {
                          void onCreateVariant(asset.id, label.trim());
                        }
                      }}
                    >
                      <CopyPlus size={13} />
                      + 剧情演变版
                    </button>
                  </div>
                  {isDirty && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        await onSaveAsset(d);
                        setDrafts((prev) => {
                          const next = { ...prev };
                          delete next[asset.id];
                          return next;
                        });
                      }}
                    >
                      <Save size={13} />
                      保存并同步全剧
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
