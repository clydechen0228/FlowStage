import React, { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Film, Loader2, Play, Sparkles, Terminal, X, XCircle } from 'lucide-react';
import { apiRequest } from '../api';
import type { AspectRatio, StudioProject } from '../sharedProxy';

interface AutoPilotStep {
  id: string;
  toolName: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'failed';
  argsSummary: string;
  resultSummary?: string;
  error?: string;
  durationMs?: number;
}

interface AutoPilotRunState {
  runId: string;
  status: 'running' | 'done' | 'failed';
  mode: 'new_project' | 'existing_project';
  plannerModel: string;
  directorNote: string;
  projectId: string;
  title: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  masterArtifactId?: string;
  googleFlowPackReady?: boolean;
  steps: AutoPilotStep[];
  error?: string;
}

interface Props {
  activeProject: StudioProject | null;
  onClose: () => void;
  onCompleted: (projectId: string, openStage: 'compositor' | 'production') => Promise<void>;
}

export const AutoPilotModal: React.FC<Props> = ({ activeProject, onClose, onCompleted }) => {
  const [mode, setMode] = useState<'new_project' | 'existing_project'>(
    activeProject ? 'existing_project' : 'new_project',
  );
  const [title, setTitle] = useState(activeProject ? `${activeProject.title}` : '星光茶室 · 东方赛博短片');
  const [premise, setPremise] = useState(
    activeProject?.premise ||
      '雨夜霓虹与古老木质茶室交织，调香师点亮一盏琥珀香炉，记忆里的山谷晨雾在玻璃窗上缓缓展开，传递温暖与重逢。',
  );
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(activeProject?.aspectRatio || '16:9');
  const [targetDurationSec, setTargetDurationSec] = useState<number>(activeProject?.targetDurationSec || 20);
  const [generateIngredients, setGenerateIngredients] = useState(true);
  const [generateShotMedia, setGenerateShotMedia] = useState(true);
  const [generateAudio, setGenerateAudio] = useState(true);
  const [composeMaster, setComposeMaster] = useState(true);
  const [highQuality, setHighQuality] = useState(false);

  const [run, setRun] = useState<AutoPilotRunState | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!run || run.status !== 'running') return;
    const timer = setInterval(async () => {
      try {
        const next = await apiRequest<AutoPilotRunState>(`/api/agent/autopilot/${encodeURIComponent(run.runId)}`);
        setRun(next);
      } catch (e) {
        setError((e as Error).message);
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [run?.runId, run?.status]);

  const startAutoPilot = async () => {
    setLaunching(true);
    setError('');
    try {
      const payload =
        mode === 'existing_project' && activeProject
          ? {
              projectId: activeProject.id,
              generateIngredients,
              generateShotMedia,
              generateAudio,
              composeMaster,
              highQuality,
            }
          : {
              title: title.trim() || 'AI 导演短片',
              premise: premise.trim(),
              aspectRatio,
              targetDurationSec,
              generateIngredients,
              generateShotMedia,
              generateAudio,
              composeMaster,
              highQuality,
            };
      const started = await apiRequest<AutoPilotRunState>('/api/agent/autopilot', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setRun(started);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLaunching(false);
    }
  };

  const doneCount = run ? run.steps.filter((s) => s.status === 'done' || s.status === 'skipped').length : 0;
  const totalCount = run ? run.steps.length : 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="AI 导演一键自动出片 Agent">
      <div className="modal-card stack-md" style={{ maxWidth: 760, width: '94vw', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="row-between">
          <div>
            <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bot size={18} color="var(--accent-amber)" />
              AI 导演一键自动出片 Agent (MCP Tool-Calling)
            </h3>
            <p className="section-desc" style={{ marginTop: 4 }}>
              自动调度 FlowStage 内置 11 项 MCP 制片工具（以及你配置的外部 Google GenMedia MCP / API），全自动完成编剧 → 资产定妆 → 导演拆镜 → 镜头渲染 → 配音配乐 → 母版合成。
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭窗口">
            <X size={16} />
          </button>
        </div>

        {error && (
          <div role="alert" className="banner banner-error">
            <XCircle size={15} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {!run ? (
          <div className="stack-md">
            <div className="row-wrap">
              <button
                type="button"
                className={`btn btn-sm ${mode === 'new_project' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setMode('new_project')}
              >
                <Sparkles size={13} />
                从一句话创意新建并自动出片
              </button>
              {activeProject && (
                <button
                  type="button"
                  className={`btn btn-sm ${mode === 'existing_project' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setMode('existing_project')}
                >
                  <Film size={13} />
                  对当前影片《{activeProject.title}》一键跑完全流程
                </button>
              )}
            </div>

            {mode === 'new_project' && (
              <div className="panel-inset stack-sm">
                <label className="field-label">
                  影片名称
                  <input
                    id="input-autopilot-title"
                    className="input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="输入影片标题..."
                  />
                </label>
                <div className="grid-2">
                  <label className="field-label">
                    画幅构图
                    <select
                      className="select"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                    >
                      <option value="16:9">16:9 横屏电影</option>
                      <option value="9:16">9:16 竖屏短片</option>
                    </select>
                  </label>
                  <label className="field-label">
                    目标时长 (秒)
                    <input
                      className="input mono"
                      type="number"
                      min={12}
                      max={90}
                      value={targetDurationSec}
                      onChange={(e) => setTargetDurationSec(Number(e.target.value) || 20)}
                    />
                  </label>
                </div>
                <label className="field-label">
                  一句话创意 / 故事核心
                  <textarea
                    id="input-autopilot-premise"
                    className="textarea"
                    rows={3}
                    value={premise}
                    onChange={(e) => setPremise(e.target.value)}
                    placeholder="描述你想拍的故事、角色、氛围与镜头节奏..."
                  />
                </label>
              </div>
            )}

            <div className="panel-inset stack-sm">
              <strong style={{ fontSize: 12.5 }}>Agent 自动执行阶段开关</strong>
              <div className="grid-2" style={{ gap: 8, fontSize: 12.5 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={generateIngredients}
                    onChange={(e) => setGenerateIngredients(e.target.checked)}
                  />
                  生成核心 Flow Ingredients 定妆图
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={generateShotMedia}
                    onChange={(e) => setGenerateShotMedia(e.target.checked)}
                  />
                  逐镜生成首帧与动态视频 Take
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={generateAudio}
                    onChange={(e) => setGenerateAudio(e.target.checked)}
                  />
                  生成口播配音 (TTS) 与原创配乐 (Lyria)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={composeMaster}
                    onChange={(e) => setComposeMaster(e.target.checked)}
                  />
                  FFmpeg 多轨自动合成母版 MP4
                </label>
              </div>
              {composeMaster && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={highQuality}
                    onChange={(e) => setHighQuality(e.target.checked)}
                  />
                  启用高码率母版输出 (CRF 18，耗时略长)
                </label>
              )}
            </div>

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button
                id="btn-start-autopilot"
                type="button"
                className="btn btn-primary"
                disabled={launching || (mode === 'new_project' && !premise.trim())}
                onClick={() => void startAutoPilot()}
              >
                {launching ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
                启动 AI 导演自动出片
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-md">
            <div className="panel-inset stack-sm">
              <div className="row-between">
                <strong style={{ fontSize: 13.5 }}>
                  《{run.title}》 · {run.aspectRatio}
                </strong>
                <span
                  className={`badge ${
                    run.status === 'done'
                      ? 'badge-jade'
                      : run.status === 'failed'
                        ? 'badge-rose'
                        : 'badge-amber'
                  }`}
                >
                  {run.status === 'running'
                    ? `MCP 执行中 (${doneCount}/${totalCount})`
                    : run.status === 'done'
                      ? '全流程制作完成'
                      : '执行中断'}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{run.directorNote}</div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Planner: {run.plannerModel} · Run ID: {run.runId}
              </div>
            </div>

            <div className="stack-sm" style={{ maxHeight: 320, overflowY: 'auto' }}>
              {run.steps.map((step) => (
                <div
                  key={step.id}
                  className="panel-inset"
                  style={{
                    padding: '9px 12px',
                    borderColor:
                      step.status === 'running'
                        ? 'var(--accent-amber)'
                        : step.status === 'failed'
                          ? 'var(--accent-rose)'
                          : undefined,
                  }}
                >
                  <div className="row-between">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {step.status === 'done' ? (
                        <CheckCircle2 size={15} color="var(--accent-jade)" />
                      ) : step.status === 'running' ? (
                        <Loader2 size={15} color="var(--accent-amber)" className="spin" />
                      ) : step.status === 'failed' ? (
                        <XCircle size={15} color="var(--accent-rose)" />
                      ) : (
                        <Terminal size={14} color="var(--text-muted)" />
                      )}
                      <strong style={{ fontSize: 12.5 }}>{step.label}</strong>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="badge badge-neutral mono" style={{ fontSize: 10.5 }}>
                        {step.toolName}
                      </span>
                      {typeof step.durationMs === 'number' && (
                        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {(step.durationMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {step.error ? (
                      <span style={{ color: 'var(--accent-rose)' }}>错误：{step.error}</span>
                    ) : step.resultSummary ? (
                      step.resultSummary
                    ) : (
                      step.argsSummary
                    )}
                  </div>
                </div>
              ))}
            </div>

            {run.status === 'done' && run.masterArtifactId && (
              <div className="panel-inset stack-sm">
                <strong style={{ fontSize: 12.5, color: 'var(--accent-jade)' }}>
                  自动合成成片预览 (Master H.264 / AAC MP4)
                </strong>
                <video
                  controls
                  playsInline
                  src={`/api/media/${encodeURIComponent(run.masterArtifactId)}`}
                  style={{ width: '100%', maxHeight: 280, borderRadius: 8, background: '#000' }}
                />
              </div>
            )}

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              {run.status !== 'running' && (
                <button type="button" className="btn btn-secondary" onClick={() => setRun(null)}>
                  再跑一次
                </button>
              )}
              {run.projectId && (
                <button
                  id="btn-open-autopilot-result"
                  type="button"
                  className="btn btn-primary"
                  disabled={run.status === 'running'}
                  onClick={() => void onCompleted(run.projectId, run.masterArtifactId ? 'compositor' : 'production')}
                >
                  <Film size={14} />
                  {run.masterArtifactId ? '进入合成精剪台查看成片' : '进入项目继续精修'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
