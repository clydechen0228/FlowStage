import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  History,
  Layers,
  Music,
  RotateCcw,
  Sliders,
  Sparkles,
  Type,
  Volume2,
} from 'lucide-react';
import type { MediaArtifactRecord, StudioProject } from '../sharedProxy';

export const CompositorStage: React.FC<{
  project: StudioProject;
  artifacts: MediaArtifactRecord[];
  busy: boolean;
  onSaveProject: (next: StudioProject) => Promise<void>;
  onComposeMaster: (highQuality: boolean) => Promise<void>;
  onRestoreRun: (runId: string) => Promise<void>;
  onJumpToShot: (idx: number) => void;
}> = ({ project, artifacts, busy, onSaveProject, onComposeMaster, onRestoreRun, onJumpToShot }) => {
  const [highQuality, setHighQuality] = useState(true);
  const [previewArtifactId, setPreviewArtifactId] = useState<string>('');
  const [selectedTimelineShot, setSelectedTimelineShot] = useState(0);

  const activeMasterId = previewArtifactId || project.latestMasterArtifactId || '';
  const totalSec = Math.max(1, project.storyboard.reduce((a, s) => a + s.durationSec, 0));

  const updateAudio = (patch: Partial<StudioProject['audio']>) => {
    void onSaveProject({ ...project, audio: { ...project.audio, ...patch } });
  };

  const downloadSrt = () => {
    const srt = project.audio.srtSubtitles || '';
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.id}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack-lg" id="stage-compositor">
      {/* TOP: CINEMA MONITOR & FFMPEG MASTER MIXING DESK */}
      <div className="studio-split-wide">
        <section className="panel stack-md">
          <div className="row-between">
            <div>
              <h2 className="section-title">
                <Film size={18} color="var(--accent-amber)" />
                04 · 合成精剪监视器 ({project.aspectRatio})
              </h2>
              <p className="section-desc">
                自动缓存未变更镜头的 SHA-256 编码片段，执行 <code className="mono">xfade</code> 交叉叠化/淡黑转场、人声闪避混音与
                Noto Sans CJK 字幕烧录，输出标准 H.264/AAC 流媒体母版。
              </p>
            </div>
            {activeMasterId && (
              <a
                id="link-download-master-mp4"
                className="btn btn-secondary btn-sm"
                href={`/api/media/${activeMasterId}?download=1`}
                download={`${project.title}-master.mp4`}
              >
                <Download size={14} />
                下载当前 MP4 母版
              </a>
            )}
          </div>

          <div className={`monitor-frame ${project.aspectRatio === '16:9' ? 'monitor-16-9' : 'monitor-9-16'}`}>
            {activeMasterId ? (
              <video id="master-video-player" key={activeMasterId} src={`/api/media/${activeMasterId}`} controls playsInline />
            ) : (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
                尚未合成整片母版。点击右侧「一键多轨合成成片母版」即可自动补齐缺失镜头并输出有声有字幕完整 MP4。
              </div>
            )}
          </div>
        </section>

        <aside className="panel stack-md">
          <div>
            <h3 className="section-title">
              <Sliders size={17} color="var(--accent-amber)" />
              母版混音、字幕与编码总线
            </h3>
            <p className="section-desc">调整音量平衡或字幕开关后重新合成将生成新版本，历史成片与校验哈希永久保留。</p>
          </div>

          <label className="field-label">
            视频原声与旁白混音策略（防止旁白压掉视频人物对白）
            <select
              id="select-narration-mix-mode"
              className="select"
              value={project.audio.narrationMixMode || 'balanced'}
              onChange={(e) =>
                updateAudio({
                  narrationMixMode: e.target.value as 'video_first' | 'balanced' | 'narration_only',
                })
              }
            >
              <option value="video_first">仅留视频原声对白 + 配乐（关闭外部旁白，推荐 Omni/Veo 带声镜头）</option>
              <option value="balanced">视频原声优先 + 精简柔和旁白 + 配乐（三轨平衡）</option>
              <option value="narration_only">纯外部 A1 配音 + 配乐（静音视频原声，适合静帧漫剧）</option>
            </select>
          </label>

          {project.audio.narrationMixMode !== 'narration_only' && (
            <label className="field-label">
              <span className="row-between">
                <span>V0 视频原生对白 / 音效音量 (Video Native Audio)</span>
                <span className="mono">{Math.round((project.audio.videoAudioVolume ?? 1.0) * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={project.audio.videoAudioVolume ?? 1.0}
                onChange={(e) => updateAudio({ videoAudioVolume: Number(e.target.value) })}
              />
            </label>
          )}

          {project.audio.narrationMixMode !== 'video_first' && (
            <label className="field-label">
              <span className="row-between">
                <span>A1 外部口播旁白增益 (Voice Gain)</span>
                <span className="mono">{Math.round(project.audio.voiceVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={project.audio.voiceVolume}
                onChange={(e) => updateAudio({ voiceVolume: Number(e.target.value) })}
              />
            </label>
          )}

          <label className="field-label">
            <span className="row-between">
              <span>A2 电影配乐音量 (Score Level)</span>
              <span className="mono">{Math.round(project.audio.bgmVolume * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={1.0}
              step={0.05}
              value={project.audio.bgmVolume}
              onChange={(e) => updateAudio({ bgmVolume: Number(e.target.value) })}
            />
          </label>

          <div className="panel-inset stack-sm">
            <label className="row-wrap" style={{ cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={project.audio.autoDucking}
                onChange={(e) => updateAudio({ autoDucking: e.target.checked })}
              />
              启用人声自动闪避 (Auto-Ducking · 口播段自动压低配乐)
            </label>
            <label className="row-wrap" style={{ cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={project.audio.burnSubtitles}
                onChange={(e) => updateAudio({ burnSubtitles: e.target.checked })}
              />
              烧录 SRT 电影字幕轨 (Noto Sans CJK 描边字幕)
            </label>
            <label className="row-wrap" style={{ cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={highQuality}
                onChange={(e) => setHighQuality(e.target.checked)}
              />
              高码率母版编码 (CRF 19 · +faststart)
            </label>
          </div>

          <button
            id="btn-compose-master"
            type="button"
            className="btn btn-primary"
            disabled={busy || !project.storyboard.length}
            onClick={() => void onComposeMaster(highQuality)}
          >
            <Sparkles size={15} />
            {busy ? 'FFmpeg 多轨合成与编码中…' : '一键多轨合成成片母版 (.mp4)'}
          </button>

          <div className="row-wrap">
            <button type="button" className="btn btn-secondary btn-sm" onClick={downloadSrt}>
              <Download size={13} />
              导出独立 SRT 字幕
            </button>
            <a
              className="btn btn-secondary btn-sm"
              href={`/api/projects/${encodeURIComponent(project.id)}/google-flow-pack`}
              download={`${project.id}.flowstage.json`}
            >
              <Download size={13} />
              导出 Flow Scenebuilder 包
            </a>
          </div>
        </aside>
      </div>

      {/* FIVE-TRACK INTERACTIVE NLE TIMELINE */}
      <section className="panel stack-md">
        <div className="row-between">
          <h3 className="section-title">
            <Layers size={17} color="var(--accent-amber)" />
            多轨非线性时间轴 (Multi-Track NLE Timeline · {totalSec}s)
          </h3>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>点击轨道上的镜头块可定位或跳转至制作工坊精修</span>
        </div>

        <div className="nle-timeline">
          {/* V1 Video Track */}
          <div className="nle-track-row">
            <div className="nle-track-label">
              <Film size={13} color="var(--accent-amber)" />
              V1 画面主轨
            </div>
            <div className="nle-track-lane">
              {project.storyboard.map((s, idx) => (
                <div
                  key={s.id}
                  style={{ flex: s.durationSec }}
                  className={`nle-clip nle-clip-video ${selectedTimelineShot === idx ? 'active' : ''}`}
                  onClick={() => setSelectedTimelineShot(idx)}
                  onDoubleClick={() => onJumpToShot(idx)}
                  title={`双击跳转精修第 ${idx + 1} 镜 (${s.timestamp})`}
                >
                  <span>
                    #{idx + 1} {s.shotSize.split(' ')[0]} · {s.durationSec}s
                  </span>
                  {s.activeTakeArtifactId && <CheckCircle2 size={11} />}
                </div>
              ))}
            </div>
          </div>

          {/* T1 Screen Typography Track */}
          <div className="nle-track-row">
            <div className="nle-track-label">
              <Type size={13} />
              T1 字卡转场
            </div>
            <div className="nle-track-lane">
              {project.storyboard.map((s, idx) => (
                <div key={s.id} style={{ flex: s.durationSec }} className="nle-clip nle-clip-text">
                  <span>{s.onScreenText || `Shot ${idx + 1}`}</span>
                  <span className="mono" style={{ opacity: 0.65, fontSize: 10 }}>
                    {s.transition}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* A1 Voiceover Track */}
          <div className="nle-track-row">
            <div className="nle-track-label">
              <Volume2 size={13} color="var(--accent-jade)" />
              A1 口播音轨
            </div>
            <div className="nle-track-lane">
              <div className="nle-clip nle-clip-voice">
                <span>
                  {project.audio.narrationArtifactId
                    ? `连续配音 (${project.audio.voiceId} · 实测 ${project.audio.measuredNarrationSec}s)`
                    : '待生成连续配音（合成母版时自动生成）'}
                </span>
                <span className="mono">Gain {Math.round(project.audio.voiceVolume * 100)}%</span>
              </div>
            </div>
          </div>

          {/* A2 Original Score Track */}
          <div className="nle-track-row">
            <div className="nle-track-label">
              <Music size={13} color="var(--accent-sky)" />
              A2 原创配乐
            </div>
            <div className="nle-track-lane">
              <div className="nle-clip nle-clip-music">
                <span>
                  {project.audio.musicArtifactId
                    ? `配乐轨 (${project.audio.musicModel} · ${project.audio.measuredMusicSec}s)`
                    : `待生成配乐 (${project.audio.musicMood})`}
                </span>
                <span className="mono">
                  {project.audio.autoDucking ? 'Auto-Duck ON' : `Vol ${Math.round(project.audio.bgmVolume * 100)}%`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* IMMUTABLE MASTER VERSION LEDGER & MEDIA VAULT */}
      <div className="grid-2">
        <section className="panel stack-md">
          <h3 className="section-title">
            <History size={17} color="var(--accent-amber)" />
            成片母版版本账本 (VideoRunManifest · {project.runs.length})
          </h3>
          {project.runs.length === 0 ? (
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>暂无已归档成片版本。</p>
          ) : (
            <div className="stack-sm">
              {project.runs.map((run) => (
                <article key={run.id} className="panel-inset stack-sm">
                  <div className="row-between">
                    <div className="row-wrap">
                      <span className="badge badge-amber mono">v{run.revision}</span>
                      <strong style={{ fontSize: 13 }}>{run.title}</strong>
                    </div>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {run.durationSec}s · {(run.byteSize / 1024).toFixed(0)} KB
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    SHA-256: {run.outputSha256.slice(0, 24)}… · 缓存命中 {run.segmentsReused} 段 / 新渲染 {run.segmentsRendered} 段 · 转场{' '}
                    {run.transitionsApplied} 处
                  </div>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className={`btn btn-sm ${activeMasterId === run.outputArtifactId ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setPreviewArtifactId(run.outputArtifactId)}
                    >
                      在监视器播放
                    </button>
                    <a
                      className="btn btn-secondary btn-sm"
                      href={`/api/media/${run.outputArtifactId}?download=1`}
                      download={`master-v${run.revision}.mp4`}
                    >
                      <Download size={12} />
                      下载
                    </a>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => void onRestoreRun(run.id)}
                    >
                      <RotateCcw size={12} />
                      回载此版分镜快照
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="panel stack-md">
          <h3 className="section-title">项目归档媒体资产库 ({artifacts.length})</h3>
          <div className="stack-sm" style={{ maxHeight: 340, overflowY: 'auto' }}>
            {artifacts.map((art) => (
              <div key={art.id} className="panel-inset row-between" style={{ padding: '9px 12px', fontSize: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {art.title}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {art.kind.toUpperCase()} · {(art.byteSize / 1024).toFixed(0)} KB · sha256:{art.sha256.slice(0, 12)}
                  </div>
                </div>
                <div className="row-wrap">
                  <span className={`badge ${art.sourceMode === 'live_ai' ? 'badge-jade' : 'badge-neutral'}`}>
                    {art.sourceMode === 'live_ai' ? '在线 AI' : art.sourceMode === 'uploaded' ? '外部导入' : '本地引擎'}
                  </span>
                  <a className="btn btn-ghost btn-sm" href={`/api/media/${art.id}?download=1`} download={art.filename}>
                    <Download size={12} />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
