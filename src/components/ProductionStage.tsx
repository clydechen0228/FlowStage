import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Headphones,
  Image as ImageIcon,
  Layers,
  Music,
  Play,
  Puzzle,
  ShieldCheck,
  Upload,
  Video,
} from 'lucide-react';
import {
  CAMERA_CONTROLS,
  COMIC_EFFECT_OPTIONS,
  musicEnergies,
  musicStyles,
  type BatchJobState,
  type ComicEffectId,
  type MusicEnergy,
  type MusicLengthMode,
  type MusicMoodId,
  type MusicStyleId,
  type MusicVocalMode,
  type ProductionRoute,
  type StudioProject,
} from '../sharedProxy';
import { fileToBase64 } from '../api';

export const ProductionStage: React.FC<{
  project: StudioProject;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  batch: BatchJobState | null;
  busy: boolean;
  continuityReport: string;
  onSaveProject: (next: StudioProject) => Promise<void>;
  onGenerateKeyframe: (shotIndex: number, slot: 'start' | 'end') => Promise<void>;
  onGenerateTake: (shotIndex: number) => Promise<void>;
  onUploadShotMedia: (shotIndex: number, payload: { dataBase64: string; mimeType: string; filename: string }) => Promise<void>;
  onStartBatch: (onlyMissing: boolean) => Promise<void>;
  onRunContinuityReview: () => Promise<void>;
  onGenerateNarration: (autoFit: boolean) => Promise<void>;
  onGenerateScore: () => Promise<void>;
  onUploadScore: (payload: { dataBase64: string; mimeType: string; filename: string }) => Promise<void>;
  onNextStage: () => void;
}> = ({
  project,
  selectedShotIndex,
  onSelectShotIndex,
  batch,
  busy,
  continuityReport,
  onSaveProject,
  onGenerateKeyframe,
  onGenerateTake,
  onUploadShotMedia,
  onStartBatch,
  onRunContinuityReview,
  onGenerateNarration,
  onGenerateScore,
  onUploadScore,
  onNextStage,
}) => {
  const [autoFitTts, setAutoFitTts] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const [flowCopyTip, setFlowCopyTip] = useState('');
  const safeIdx = Math.min(Math.max(0, selectedShotIndex), Math.max(0, project.storyboard.length - 1));
  const shot = project.storyboard[safeIdx];
  const readyShots = project.storyboard.filter((s) => Boolean(s.activeTakeArtifactId || s.startFrameArtifactId)).length;
  const batchRunning = batch?.status === 'running';
  const batchPct =
    batch && batch.targetShotIndices.length
      ? Math.round((batch.completedShotIndices.length / batch.targetShotIndices.length) * 100)
      : 0;

  const handleUploadFile = async (file: File) => {
    if (!['video/mp4', 'image/png', 'image/jpeg'].includes(file.type)) {
      setFlowCopyTip('仅支持拖入 MP4 视频或 PNG/JPG 图片。');
      return;
    }
    const dataBase64 = await fileToBase64(file);
    await onUploadShotMedia(safeIdx, {
      dataBase64,
      mimeType: file.type,
      filename: file.name,
    });
    setFlowCopyTip(`已将 ${file.name} 绑定至第 ${safeIdx + 1} 镜！`);
  };

  const handleCopyAndOpenGoogleFlow = async () => {
    if (!shot) return;
    const camLabel = CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion)?.label || shot.cameraMotion;
    const prompt = (shot.artDirection?.veoFlowPrompt || shot.visualScene || '').trim();
    const compiled = `${prompt}\n[Shot ${safeIdx + 1} · ${project.aspectRatio} · ${shot.durationSec}s · Camera: ${camLabel}]`;
    try {
      await navigator.clipboard.writeText(compiled);
      setFlowCopyTip(`已复制第 ${safeIdx + 1} 镜 Veo 提示词，正在打开 flow.google.com（生成后直接把 MP4 拖到上方画面即可回传）。`);
    } catch {
      setFlowCopyTip('正在打开 flow.google.com，可手动复制下方提示词粘贴使用。');
    }
    window.open('https://flow.google.com', '_blank', 'noopener,noreferrer');
  };

  const updateShotField = (patch: Partial<typeof shot>) => {
    if (!shot) return;
    const nextShots = project.storyboard.map((s, i) => (i === safeIdx ? { ...s, ...patch } : s));
    void onSaveProject({ ...project, storyboard: nextShots });
  };

  const updateAudio = (patch: Partial<StudioProject['audio']>) => {
    void onSaveProject({ ...project, audio: { ...project.audio, ...patch } });
  };

  return (
    <div className="stack-lg" id="stage-production">
      {/* TOP ORCHESTRATION BAR: BATCH FOUNDRY, CONTINUITY & GOOGLE FLOW BRIDGE */}
      <section className="panel stack-md">
        <div className="row-between">
          <div>
            <h2 className="section-title">
              <Layers size={18} color="var(--accent-amber)" />
              03 · 多模态制作工坊 (Veo 3.1 / Nano Banana / Lyria / Google Flow 协同)
            </h2>
            <p className="section-desc">
              已完成镜头素材 <strong className="mono">{readyShots} / {project.storyboard.length}</strong>。支持单镜首尾关键帧锁型、多版本
              Take 择优、断点续做批量制片，以及一键导出 <code className="mono">flow.google.com</code> Scenebuilder 工程包。
            </p>
          </div>
          <div className="row-wrap">
            <button
              id="btn-batch-produce"
              type="button"
              className="btn btn-primary"
              disabled={busy || batchRunning || !project.storyboard.length}
              onClick={() => void onStartBatch(false)}
            >
              <Play size={14} />
              {batchRunning ? `批量制片中 (${batchPct}%)…` : '一键批量生成全部镜头'}
            </button>
            {readyShots > 0 && readyShots < project.storyboard.length && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || batchRunning}
                onClick={() => void onStartBatch(true)}
              >
                仅补齐缺失镜头 ({project.storyboard.length - readyShots})
              </button>
            )}
            <button
              id="btn-continuity-review"
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void onRunContinuityReview()}
            >
              <ShieldCheck size={14} />
              AI 连续性核查
            </button>
            <a
              id="link-export-google-flow"
              className="btn btn-secondary"
              href={`/api/projects/${encodeURIComponent(project.id)}/google-flow-pack`}
              download={`${project.id}.flowstage.json`}
            >
              <Download size={14} />
              导出 Google Flow 协同包
            </a>
            <a
              id="link-download-chrome-bridge"
              className="btn btn-secondary"
              href="/api/flow-bridge/extension.zip"
              download="flowstage-google-flow-bridge.zip"
              title="解压后在 chrome://extensions 加载，即可在 flow.google.com 网页旁一键填入提示词并回传 MP4"
            >
              <Puzzle size={14} />
              下载 Chrome 联动插件 (.zip)
            </a>
            <button id="btn-goto-compositor" type="button" className="btn btn-secondary" onClick={onNextStage}>
              进入 04 · 合成精剪
              <ArrowRight size={14} />
            </button>
          </div>
        </div>

        {batch && (
          <div className="panel-inset stack-sm">
            <div className="row-between" style={{ fontSize: 12.5 }}>
              <span>
                {batch.status === 'running'
                  ? `正在制作第 ${(batch.currentShotIndex ?? 0) + 1} 镜（已完成 ${batch.completedShotIndices.length}/${batch.targetShotIndices.length}）`
                  : batch.status === 'completed'
                    ? `批量镜头制片全部完成 (${batch.completedShotIndices.length}/${batch.targetShotIndices.length})`
                    : `批量镜头制片中断 (${batch.completedShotIndices.length}/${batch.targetShotIndices.length})`}
              </span>
              <span
                className={`badge ${
                  batch.status === 'completed'
                    ? 'badge-jade'
                    : batch.status === 'failed'
                      ? 'badge-rose'
                      : 'badge-amber'
                } mono`}
              >
                {batch.status === 'failed' ? '失败' : `${batchPct}%`}
              </span>
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${batchPct}%` }} />
            </div>
            {batch.status === 'failed' && batch.error && (
              <div className="banner banner-error" role="alert" style={{ fontSize: 12 }}>
                <span>失败原因：{batch.error.slice(0, 320)}</span>
              </div>
            )}
            {batch.logs && batch.logs.length > 0 && (
              <div
                className="mono"
                style={{
                  background: 'rgba(0,0,0,0.28)',
                  borderRadius: 6,
                  padding: '8px 10px',
                  maxHeight: 150,
                  overflowY: 'auto',
                  fontSize: 11.5,
                  lineHeight: 1.55,
                }}
              >
                {batch.logs.map((entry, idx) => (
                  <div
                    key={idx}
                    style={{
                      color:
                        entry.level === 'error'
                          ? 'var(--accent-rose)'
                          : entry.level === 'warn'
                            ? 'var(--accent-amber)'
                            : entry.level === 'ok'
                              ? 'var(--accent-jade)'
                              : 'var(--text-secondary)',
                    }}
                  >
                    [{entry.time}] {entry.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {continuityReport && (
          <div className="panel-inset stack-sm" role="status">
            <strong style={{ fontSize: 12.5, color: 'var(--accent-jade)' }}>跨镜头连续性与口播密度核查报告</strong>
            <p style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>{continuityReport}</p>
          </div>
        )}
      </section>

      <div className="studio-split-wide">
        {/* LEFT: SHOT RAIL + PER-SHOT PRODUCTION FOUNDRY */}
        <div className="panel stack-md">
          <div className="row-wrap">
            {project.storyboard.map((s, idx) => {
              const hasTake = Boolean(s.activeTakeArtifactId);
              return (
                <button
                  key={s.id}
                  id={`btn-select-shot-${idx}`}
                  type="button"
                  className={`btn btn-sm ${idx === safeIdx ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => onSelectShotIndex(idx)}
                >
                  <span className="mono">#{idx + 1}</span>
                  {hasTake && <CheckCircle2 size={12} />}
                </button>
              );
            })}
          </div>

          {shot ? (
            <div className="stack-md">
              <div className="row-between">
                <div>
                  <h3 style={{ fontSize: 15, fontWeight: 700 }}>
                    第 {safeIdx + 1} 镜 · <span className="mono">{shot.timestamp}</span> ({shot.shotSize})
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    叙事目的：{shot.purpose} · 机位：{CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion)?.label}
                  </p>
                </div>
                <select
                  className="select"
                  style={{ width: 210 }}
                  value={shot.productionRoute}
                  onChange={(e) => updateShotField({ productionRoute: e.target.value as ProductionRoute })}
                >
                  <option value="veo_video">通路：Veo 3.1 动态视频</option>
                  <option value="keyframes_video">通路：首帧 + 电影级运镜</option>
                  <option value="motion_svg">通路：24fps 矢量动态图形</option>
                </select>
              </div>

              {/* Active Visual Preview (supports Drag & Drop MP4/PNG/JPG from Google Flow!) */}
              <div
                className={`monitor-frame ${project.aspectRatio === '16:9' ? 'monitor-16-9' : 'monitor-9-16'}`}
                style={
                  draggingFile
                    ? { outline: '2px dashed var(--accent-amber)', outlineOffset: -4, background: 'rgba(245, 158, 11, 0.08)' }
                    : undefined
                }
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingFile(true);
                }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingFile(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleUploadFile(file);
                }}
              >
                {shot.activeTakeArtifactId ? (
                  <video key={shot.activeTakeArtifactId} src={`/api/media/${shot.activeTakeArtifactId}`} controls playsInline />
                ) : shot.startFrameArtifactId ? (
                  <img src={`/api/media/${shot.startFrameArtifactId}`} alt={`Shot ${safeIdx + 1} start frame`} />
                ) : (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                    尚未生成本镜动态画面。点击下方「制作本镜动态 Take」自动生成，或直接把从 <code>flow.google.com</code> 下载的 MP4 拖到这里。
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="row-wrap">
                <button
                  id="btn-produce-shot-take"
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || batchRunning}
                  onClick={() => void onGenerateTake(safeIdx)}
                >
                  <Video size={14} />
                  {busy ? '渲染制作中…' : '制作本镜动态 Take (.mp4)'}
                </button>
                {shot.productionRoute !== 'motion_svg' && (
                  <>
                    <button
                      id="btn-gen-start-frame"
                      type="button"
                      className="btn btn-secondary"
                      disabled={busy || batchRunning}
                      onClick={() => void onGenerateKeyframe(safeIdx, 'start')}
                    >
                      <ImageIcon size={14} />
                      生成首帧 (Start)
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busy || batchRunning}
                      onClick={() => void onGenerateKeyframe(safeIdx, 'end')}
                    >
                      <ImageIcon size={14} />
                      生成尾帧 (End)
                    </button>
                  </>
                )}
                <button
                  id="btn-open-google-flow-shot"
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handleCopyAndOpenGoogleFlow()}
                >
                  <ExternalLink size={14} />
                  复制提示词并打开 Google Flow
                </button>
                <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
                  <Upload size={14} />
                  导入 Flow 视频/图片
                  <input
                    type="file"
                    accept="video/mp4,image/png,image/jpeg"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      await handleUploadFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {flowCopyTip && (
                <div className="banner banner-ok" role="status" style={{ fontSize: 12 }}>
                  <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
                  <span>{flowCopyTip}</span>
                </div>
              )}

              {/* Keyframe Thumbnails if present */}
              {(shot.startFrameArtifactId || shot.endFrameArtifactId) && (
                <div className="grid-2">
                  {shot.startFrameArtifactId && (
                    <div className="panel-inset stack-sm">
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>首帧锚点 (Start Keyframe)</span>
                      <img
                        src={`/api/media/${shot.startFrameArtifactId}`}
                        alt="Start keyframe"
                        style={{ width: '100%', borderRadius: 6, maxHeight: 120, objectFit: 'cover' }}
                      />
                    </div>
                  )}
                  {shot.endFrameArtifactId && (
                    <div className="panel-inset stack-sm">
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>尾帧锚点 (End Keyframe)</span>
                      <img
                        src={`/api/media/${shot.endFrameArtifactId}`}
                        alt="End keyframe"
                        style={{ width: '100%', borderRadius: 6, maxHeight: 120, objectFit: 'cover' }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 2.5D Dynamic Comic FX Controls (漫剧特效与花字) */}
              <div className="grid-2">
                <label className="field-label">
                  漫剧 2.5D 动态特效 (速度线 / 震屏 / 急推 / 卷轴)
                  <select
                    id="select-shot-comic-fx"
                    className="select"
                    value={shot.comicEffect || 'none'}
                    onChange={(e) => updateShotField({ comicEffect: e.target.value as ComicEffectId })}
                  >
                    {COMIC_EFFECT_OPTIONS.map((fx) => (
                      <option key={fx.id} value={fx.id}>
                        {fx.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  漫剧画面情绪花字 / 章节标题（渲染时叠加至画面）
                  <input
                    id="input-shot-comic-text"
                    className="input"
                    placeholder="例如：轰——！ / 卷一 · 铁火入汴梁"
                    value={shot.comicOverlayText || ''}
                    onChange={(e) => updateShotField({ comicOverlayText: e.target.value })}
                  />
                </label>
              </div>

              {/* Compiled Google Flow Veo 3.1 Prompt Editor */}
              <label className="field-label">
                Google Flow / Veo 3.1 编译提示词（已自动融合 Ingredients 外貌与机位参数，可手工微调）
                <textarea
                  className="textarea mono"
                  style={{ fontSize: 12 }}
                  rows={3}
                  value={shot.artDirection?.veoFlowPrompt || shot.visualScene}
                  onChange={(e) =>
                    updateShotField({
                      artDirection: {
                        prompt: e.target.value,
                        veoFlowPrompt: e.target.value,
                        negativePrompt: shot.artDirection?.negativePrompt || 'text, watermark, subtitle',
                        motionNotes: shot.artDirection?.motionNotes || '',
                        lightingNotes: shot.artDirection?.lightingNotes || '',
                      },
                    })
                  }
                />
              </label>

              {/* Multi-Take Ledger & Continuity Sign-off */}
              <div className="panel-inset stack-sm">
                <div className="row-between">
                  <strong style={{ fontSize: 12.5 }}>本镜历史 Take 账本 ({shot.takes.length}) & 连续性签收</strong>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className={`btn btn-sm ${shot.continuityStatus === 'approved' ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={!shot.activeTakeArtifactId}
                      onClick={() => updateShotField({ continuityStatus: 'approved' })}
                    >
                      确认本镜连续
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${shot.continuityStatus === 'needs_revision' ? 'btn-secondary' : 'btn-ghost'}`}
                      onClick={() => updateShotField({ continuityStatus: 'needs_revision' })}
                    >
                      标记需重做
                    </button>
                  </div>
                </div>
                {shot.takes.length === 0 ? (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>暂无历史 Take 记录。</span>
                ) : (
                  <div className="stack-sm">
                    {shot.takes.map((t, ti) => {
                      const active = shot.activeTakeArtifactId === t.artifactId;
                      return (
                        <div key={t.id} className="row-between" style={{ fontSize: 12 }}>
                          <div className="row-wrap">
                            <span className={`badge ${t.sourceMode === 'live_ai' ? 'badge-jade' : 'badge-sky'}`}>
                              {t.sourceMode === 'live_ai' ? '在线模型' : t.sourceMode === 'uploaded' ? '外部导入' : '本地引擎'}
                            </span>
                            <span className="mono">{t.model}</span>
                          </div>
                          <button
                            type="button"
                            className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => updateShotField({ activeTakeArtifactId: t.artifactId })}
                          >
                            {active ? `当前选用 (Take #${shot.takes.length - ti})` : `切换选用 Take #${shot.takes.length - ti}`}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p style={{ color: 'var(--text-muted)' }}>请先在「02 · 导演台」生成分镜。</p>
          )}
        </div>

        {/* RIGHT: SOUND STAGE (VOICEOVER TTS + LYRIA / PROCEDURAL SCORE) */}
        <aside className="stack-lg">
          <section className="panel stack-md">
            <div>
              <h3 className="section-title">
                <Headphones size={17} color="var(--accent-amber)" />
                声音工坊 A1 · 连续旁白配音与 SRT 字幕
              </h3>
              <p className="section-desc">
                优先调用模型设置中接线的 Gemini TTS / Google Cloud Chirp 3 HD 生成整轨自然口播（消除逐镜拼接换声）；未配密钥时自动生成呼吸节拍导轨音与精确时间轴 SRT。
              </p>
            </div>

            <div className="grid-2">
              <label className="field-label">
                配音模式（支持漫剧多角色分声线）
                <select
                  id="select-voice-mode"
                  className="select"
                  value={project.audio.voiceMode || 'continuous'}
                  onChange={(e) =>
                    updateAudio({ voiceMode: e.target.value as 'continuous' | 'per_shot' | 'multi_cast' })
                  }
                >
                  <option value="continuous">单声线连续旁白</option>
                  <option value="multi_cast">漫剧多角色分声线 (旁白/主角/配角)</option>
                </select>
              </label>
              <label className="field-label">
                主旁白音色 (Gemini / Chirp 3)
                <select
                  className="select"
                  value={project.audio.voiceId}
                  onChange={(e) => updateAudio({ voiceId: e.target.value })}
                >
                  <option value="Aoede">Aoede · 温润电影女声</option>
                  <option value="Kore">Kore · 清澈知性叙述</option>
                  <option value="Charon">Charon · 沉稳磁性男声</option>
                  <option value="Puck">Puck · 灵动年轻声线</option>
                  <option value="Fenrir">Fenrir · 深沉武将/纪录片男声</option>
                </select>
              </label>
            </div>
            <label className="field-label" style={{ marginTop: -4 }}>
              <span className="row-wrap" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoFitTts}
                  onChange={(e) => setAutoFitTts(e.target.checked)}
                />
                按实测语音时长自动对齐分镜
              </span>
            </label>

            <button
              id="btn-gen-narration"
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void onGenerateNarration(autoFitTts)}
            >
              <Film size={14} />
              生成整片旁白音轨与 SRT 字幕
            </button>

            {project.audio.narrationArtifactId && (
              <div className="panel-inset stack-sm">
                <div className="row-between" style={{ fontSize: 12 }}>
                  <span className={`badge ${project.audio.narrationSourceMode === 'live_ai' ? 'badge-jade' : 'badge-sky'}`}>
                    {project.audio.narrationSourceMode === 'live_ai' ? '在线 TTS 合成' : '本地导轨合成'} ·{' '}
                    {project.audio.measuredNarrationSec}s
                  </span>
                  <span className="mono" style={{ color: 'var(--text-muted)' }}>
                    {project.audio.narrationModel}
                  </span>
                </div>
                <audio controls src={`/api/media/${project.audio.narrationArtifactId}`} style={{ width: '100%' }} />
              </div>
            )}

            <label className="field-label">
              SRT 字幕时间轴（可直接校对编辑，合成母版时支持烧录）
              <textarea
                className="textarea mono"
                style={{ fontSize: 11.5 }}
                rows={5}
                value={project.audio.srtSubtitles || ''}
                onChange={(e) => updateAudio({ srtSubtitles: e.target.value })}
              />
            </label>
          </section>

          <section className="panel stack-md">
            <div>
              <h3 className="section-title">
                <Music size={17} color="var(--accent-amber)" />
                声音工坊 A2 · 原创电影配乐与中文歌曲 (Lyria 3 / 3.5 &amp; 合成器)
              </h3>
              <p className="section-desc">
                支持调用 Google AI Studio Lyria 3 Clip（30 秒）/ Lyria 3.5（整首歌曲）与 Vertex AI Lyria 2，可生成纯音乐或带中文演唱歌词的原创配乐；未配密钥时回退内置立体声合成器。
              </p>
            </div>

            <div className="grid-2">
              <label className="field-label">
                配乐生成引擎
                <select
                  className="select"
                  value={project.audio.musicMode}
                  onChange={(e) => updateAudio({ musicMode: e.target.value as 'lyria' | 'procedural' })}
                >
                  <option value="lyria">Google Lyria 3 / 3.5 优先 (未配密钥自动回退)</option>
                  <option value="procedural">内置确定性电影配乐合成器 (零延迟)</option>
                </select>
              </label>
              <label className="field-label">
                人声 / 纯音乐模式
                <select
                  className="select"
                  value={project.audio.musicVocalMode || 'instrumental'}
                  onChange={(e) => updateAudio({ musicVocalMode: e.target.value as MusicVocalMode })}
                >
                  <option value="instrumental">背景纯音乐 (适合搭配口播旁白)</option>
                  <option value="song">带中文歌词的原创歌曲 (Lyria 演唱)</option>
                </select>
              </label>
            </div>

            <div className="grid-3">
              <label className="field-label">
                音乐风格 (9种)
                <select
                  className="select"
                  value={project.audio.musicStyleId || 'cinematic'}
                  onChange={(e) => updateAudio({ musicStyleId: e.target.value as MusicStyleId })}
                >
                  {musicStyles.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                节奏强度
                <select
                  className="select"
                  value={project.audio.musicEnergy || 'slow'}
                  onChange={(e) => updateAudio({ musicEnergy: e.target.value as MusicEnergy })}
                >
                  {Object.entries(musicEnergies).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                作品长度
                <select
                  className="select"
                  value={project.audio.musicLengthMode || 'clip'}
                  onChange={(e) => updateAudio({ musicLengthMode: e.target.value as MusicLengthMode })}
                >
                  <option value="clip">30 秒试做片段 (Lyria 3 Clip)</option>
                  <option value="full">整首完整曲目 (Lyria 3.5)</option>
                </select>
              </label>
            </div>

            {project.audio.musicMode === 'procedural' && (
              <label className="field-label">
                本地合成器调性情绪 (Mood)
                <select
                  className="select"
                  value={project.audio.musicMood}
                  onChange={(e) => updateAudio({ musicMood: e.target.value as MusicMoodId })}
                >
                  <option value="nocturne">雨夜钢琴与弦乐 Nocturne</option>
                  <option value="cinematic">温暖映画交响 Cinematic</option>
                  <option value="pulse">现代低频律动 Pulse</option>
                  <option value="ambient432">432Hz 纯净空间泛音 Ambient</option>
                </select>
              </label>
            )}

            <label className="field-label">
              Lyria 补充意象与编曲提示词
              <input
                className="input"
                value={project.audio.musicPrompt}
                onChange={(e) => updateAudio({ musicPrompt: e.target.value })}
              />
            </label>

            <div className="row-wrap">
              <button
                id="btn-gen-score"
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => void onGenerateScore()}
              >
                <Music size={14} />
                生成并归档原创{project.audio.musicVocalMode === 'song' ? '中文歌曲' : '电影配乐'}
              </button>
              <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
                <Upload size={14} />
                上传自定义配乐 (MP3/WAV)
                <input
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/m4a"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const dataBase64 = await fileToBase64(file);
                    await onUploadScore({
                      dataBase64,
                      mimeType: file.type || 'audio/mpeg',
                      filename: file.name,
                    });
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {project.audio.musicArtifactId && (
              <div className="panel-inset stack-sm">
                <div className="row-between" style={{ fontSize: 12 }}>
                  <span className={`badge ${project.audio.musicSourceMode === 'live_ai' || project.audio.musicSourceMode === 'uploaded' ? 'badge-jade' : 'badge-amber'}`}>
                    {project.audio.musicSourceMode === 'live_ai'
                      ? 'Google Lyria 生成'
                      : project.audio.musicSourceMode === 'uploaded'
                        ? '自定义上传配乐'
                        : '内置合成器兜底'} ·{' '}
                    {project.audio.measuredMusicSec}s
                  </span>
                  <span className="mono" style={{ color: 'var(--text-muted)' }}>
                    {project.audio.musicModel}
                  </span>
                </div>
                <audio controls src={`/api/media/${project.audio.musicArtifactId}`} style={{ width: '100%' }} />
                {project.audio.musicLyrics && (
                  <details>
                    <summary style={{ fontSize: 12, color: 'var(--accent-amber)', cursor: 'pointer' }}>
                      查看 Lyria 创作的歌词
                    </summary>
                    <p style={{ marginTop: 6, fontSize: 12, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>
                      {project.audio.musicLyrics}
                    </p>
                  </details>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
