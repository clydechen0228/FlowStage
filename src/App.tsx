import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Clapperboard, Cpu, Film, Layers, LogIn, LogOut, PenTool, Plus, Sparkles, Users, XCircle } from 'lucide-react';
import { apiRequest } from './api';
import { auth, onAuthStateChanged, signInWithGoogle, signOutStudio, type User } from './firebaseClient';
import type { AspectRatio, BatchJobState, GlobalAssetRecord, MediaArtifactRecord, StudioProject } from './sharedProxy';
import { ScreenwriterStage } from './components/ScreenwriterStage';
import { DirectorStage } from './components/DirectorStage';
import { ProductionStage } from './components/ProductionStage';
import { CompositorStage } from './components/CompositorStage';
import { GlobalAssetVault } from './components/GlobalAssetVault';
import { ModelSettingsPage } from './components/ModelSettingsPage';
import { AutoPilotModal } from './components/AutoPilotModal';

type StageId = 'writer' | 'director' | 'production' | 'compositor' | 'assets' | 'models';
const VALID_STAGES: StageId[] = ['writer', 'director', 'production', 'compositor', 'assets', 'models'];

function readHashStage(): StageId {
  const h = window.location.hash.replace(/^#\/?/, '') as StageId;
  return VALID_STAGES.includes(h) ? h : 'writer';
}

export const App: React.FC = () => {
  const [stage, setStageState] = useState<StageId>(() => readHashStage());
  const [user, setUser] = useState<User | null>(null);
  const setStage = useCallback((next: StageId) => {
    setStageState(next);
    window.history.replaceState(null, '', `#${next}`);
  }, []);
  useEffect(() => {
    const onHash = () => setStageState(readHashStage());
    window.addEventListener('hashchange', onHash);
    const unsubAuth = onAuthStateChanged(auth, (u) => setUser(u));
    return () => {
      window.removeEventListener('hashchange', onHash);
      unsubAuth();
    };
  }, []);
  const [projects, setProjects] = useState<Array<{ id: string; title: string; aspectRatio: AspectRatio }>>([]);
  const [project, setProject] = useState<StudioProject | null>(null);
  const [artifacts, setArtifacts] = useState<MediaArtifactRecord[]>([]);
  const [globalAssets, setGlobalAssets] = useState<GlobalAssetRecord[]>([]);
  const [batch, setBatch] = useState<BatchJobState | null>(null);
  const [selectedShotIndex, setSelectedShotIndex] = useState(0);
  const [continuityReport, setContinuityReport] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // New project dialog & AI Director Auto-Pilot modal
  const [showNewProject, setShowNewProject] = useState(false);
  const [showAutoPilot, setShowAutoPilot] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPremise, setNewPremise] = useState('');
  const [newAspect, setNewAspect] = useState<AspectRatio>('16:9');
  const [newDuration, setNewDuration] = useState(24);

  const loadProjectDetail = useCallback(async (id: string) => {
    const data = await apiRequest(`/api/projects/${encodeURIComponent(id)}`);
    setProject(data.project);
    setArtifacts(data.artifacts || []);
    setBatch(data.batch || null);
  }, []);

  const loadGlobalAssets = useCallback(async () => {
    try {
      const data = await apiRequest('/api/global-assets');
      setGlobalAssets(data.items || []);
    } catch {
      // ignore initial load error
    }
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const [list] = await Promise.all([apiRequest('/api/projects'), loadGlobalAssets()]);
      setProjects(list.items || []);
      if (list.items?.[0]?.id) {
        await loadProjectDetail(list.items[0].id);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [loadProjectDetail, loadGlobalAssets]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Poll active server-side batch job progress (skip for client-driven per-shot HTTP batch)
  useEffect(() => {
    if (!project || !batch || batch.status !== 'running' || batch.id.startsWith('client_batch_')) return;
    const timer = setInterval(() => {
      void loadProjectDetail(project.id);
    }, 2000);
    return () => clearInterval(timer);
  }, [project?.id, batch?.id, batch?.status, loadProjectDetail]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      if (label) setToast(label);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProject = async (next: StudioProject) => {
    setProject(next);
    try {
      const res = await apiRequest(`/api/projects/${encodeURIComponent(next.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ project: next }),
      });
      setProject(res.project);
      setProjects((prev) =>
        prev.map((p) => (p.id === res.project.id ? { ...p, title: res.project.title, aspectRatio: res.project.aspectRatio } : p)),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleCreateProject = async () => {
    if (!newTitle.trim()) return;
    await runAction(`已新建影片项目「${newTitle.trim()}」`, async () => {
      const created = await apiRequest<StudioProject>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          premise: newPremise.trim() || undefined,
          aspectRatio: newAspect,
          targetDurationSec: newDuration,
        }),
      });
      const list = await apiRequest('/api/projects');
      setProjects(list.items || []);
      await loadProjectDetail(created.id);
      setShowNewProject(false);
      setNewTitle('');
      setNewPremise('');
      setStage('writer');
    });
  };

  return (
    <div className="studio-shell">
      <header className="studio-topbar">
        <div className="brand-cluster">
          <div className="brand-mark" aria-hidden="true">
            FS
          </div>
          <div>
            <h1 className="brand-title">FlowStage</h1>
            <p className="brand-subtitle">AI-Native Filmmaking &amp; Google Flow Orchestration Studio</p>
          </div>

          {projects.length > 0 && (
            <div className="project-switcher">
              <select
                id="select-active-project"
                aria-label="切换当前影片项目"
                className="select"
                style={{ width: 220, padding: '6px 10px', fontSize: 13 }}
                value={project?.id || ''}
                onChange={(e) => void loadProjectDetail(e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.aspectRatio})
                  </option>
                ))}
              </select>
              <button
                id="btn-new-project"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowNewProject(true)}
              >
                <Plus size={13} />
                新建影片
              </button>
              {project && (
                <button
                  id="btn-next-episode"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  title="创建同一连续剧的下一集，自动继承全部角色/武器/场景定妆设定与上集前情提要"
                  onClick={() =>
                    void runAction('', async () => {
                      const created = await apiRequest<StudioProject>(
                        `/api/projects/${encodeURIComponent(project.id)}/next-episode`,
                        { method: 'POST', body: JSON.stringify({}) },
                      );
                      const list = await apiRequest('/api/projects');
                      setProjects(list.items || []);
                      await loadProjectDetail(created.id);
                      setStage('writer');
                      setToast(
                        `已新建连续剧《${created.title}》，自动继承 ${created.screenplay.ingredients.length} 项角色/武器/场景设定与前情提要。`,
                      );
                    })
                  }
                >
                  <Layers size={13} />
                  新建下一集
                </button>
              )}
              <button
                id="btn-open-autopilot"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowAutoPilot(true)}
              >
                <Bot size={13} />
                AI 导演自动出片
              </button>
            </div>
          )}
        </div>

        <nav className="stage-nav" role="tablist" aria-label="制片工作流阶段导航">
          <button
            id="nav-stage-writer"
            role="tab"
            aria-selected={stage === 'writer'}
            className="stage-tab"
            onClick={() => setStage('writer')}
          >
            <span className="stage-step-num">01</span>
            <PenTool size={14} />
            编剧台
          </button>
          <button
            id="nav-stage-director"
            role="tab"
            aria-selected={stage === 'director'}
            className="stage-tab"
            onClick={() => setStage('director')}
          >
            <span className="stage-step-num">02</span>
            <Clapperboard size={14} />
            导演台
          </button>
          <button
            id="nav-stage-production"
            role="tab"
            aria-selected={stage === 'production'}
            className="stage-tab"
            onClick={() => setStage('production')}
          >
            <span className="stage-step-num">03</span>
            <Layers size={14} />
            制作工坊
          </button>
          <button
            id="nav-stage-compositor"
            role="tab"
            aria-selected={stage === 'compositor'}
            className="stage-tab"
            onClick={() => setStage('compositor')}
          >
            <span className="stage-step-num">04</span>
            <Film size={14} />
            合成精剪
          </button>
          <button
            id="nav-stage-assets"
            role="tab"
            aria-selected={stage === 'assets'}
            className="stage-tab"
            onClick={() => setStage('assets')}
          >
            <Users size={14} />
            全局资产库{globalAssets.length ? ` (${globalAssets.length})` : ''}
          </button>
          <button
            id="nav-stage-models"
            role="tab"
            aria-selected={stage === 'models'}
            className="stage-tab"
            onClick={() => setStage('models')}
          >
            <Cpu size={14} color="var(--accent-amber)" />
            大模型与 Skill 设置
          </button>
          {user ? (
            <button
              id="btn-sign-out"
              type="button"
              className="btn btn-ghost btn-sm"
              title={user.email || ''}
              onClick={() => void signOutStudio()}
            >
              <LogOut size={13} />
              {user.displayName?.split(' ')[0] || '已登录'}
            </button>
          ) : (
            <button
              id="btn-google-signin"
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void signInWithGoogle().catch((e) => setError((e as Error).message))}
            >
              <LogIn size={13} />
              Sign in with Google
            </button>
          )}
        </nav>
      </header>

      <main className="studio-main stack-md">
        {toast && stage !== 'models' && (
          <div role="status" className="banner banner-ok">
            <Sparkles size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{toast}</span>
          </div>
        )}
        {error && stage !== 'models' && (
          <div role="alert" className="banner banner-error">
            <XCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {stage === 'models' ? (
          <ModelSettingsPage />
        ) : stage === 'assets' ? (
          <GlobalAssetVault
            assets={globalAssets}
            currentProject={project}
            busy={busy}
            onSaveAsset={(asset) =>
              runAction('全局资产已永久保存到 Cloudflare R2 并同步所有关联剧集。', async () => {
                const res = asset.id
                  ? await apiRequest(`/api/global-assets/${encodeURIComponent(asset.id)}`, {
                      method: 'PUT',
                      body: JSON.stringify(asset),
                    })
                  : await apiRequest('/api/global-assets', {
                      method: 'POST',
                      body: JSON.stringify(asset),
                    });
                setGlobalAssets(res.items || []);
                if (project) await loadProjectDetail(project.id);
              })
            }
            onDeleteAsset={(id) =>
              runAction('已从全局资产库删除该资产。', async () => {
                const res = await apiRequest(`/api/global-assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
                setGlobalAssets(res.items || []);
              })
            }
            onGeneratePortrait={(id) =>
              runAction('', async () => {
                const res = await apiRequest(`/api/global-assets/${encodeURIComponent(id)}/portrait`, {
                  method: 'POST',
                  body: JSON.stringify({ aspectRatio: project?.aspectRatio || '16:9' }),
                });
                setGlobalAssets(res.items || []);
                if (project) await loadProjectDetail(project.id);
                setToast(`全局定妆照已生成并同步至关联剧集（引擎：${res.model}）。`);
              })
            }
            onCreateVariant={(parentId, variantLabel) =>
              runAction('', async () => {
                const res = await apiRequest(`/api/global-assets/${encodeURIComponent(parentId)}/variant`, {
                  method: 'POST',
                  body: JSON.stringify({
                    variantLabel,
                    sourceEpisode: project ? `第${project.episodeNumber || 1}集演变` : '剧情演变',
                  }),
                });
                setGlobalAssets(res.items || []);
                setToast(`已增补剧情演变版「${variantLabel}」（自动锁脸继承母体定妆与声线），可微调服装/状态描述后点「生成全局定妆照」。`);
              })
            }
            onImportFromCurrentProject={() =>
              runAction('', async () => {
                if (!project) return;
                const res = await apiRequest(`/api/projects/${encodeURIComponent(project.id)}/global-assets/import`, {
                  method: 'POST',
                });
                setGlobalAssets(res.assets || []);
                setProject(res.project);
                setToast(`已将当前剧集设定收录进全局资产库（新增 ${res.importedCount} 项，同步 ${res.updatedCount} 项）。`);
              })
            }
            onBindToCurrentProject={(assetId) =>
              runAction('已将该全局资产（含 R2 定妆照与固定声线）挂载到当前剧集！', async () => {
                if (!project) return;
                const res = await apiRequest(
                  `/api/projects/${encodeURIComponent(project.id)}/global-assets/${encodeURIComponent(assetId)}/bind`,
                  { method: 'POST' },
                );
                setProject(res.project);
                setArtifacts(res.artifacts || []);
              })
            }
          />
        ) : project ? (
          <>
            {stage === 'writer' && (
              <ScreenwriterStage
                project={project}
                globalAssets={globalAssets}
                busy={busy}
                onSaveProject={handleSaveProject}
                onRunScreenwriter={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/screenwriter`, { method: 'POST' });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(
                      `已完成三幕剧本与 ${res.project.screenplay.ingredients.length} 项 Flow Ingredients 设定（引擎：${res.model}）。`,
                    );
                  })
                }
                onGenerateIngredientImage={(ingId) =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/ingredients/${ingId}/image`, {
                      method: 'POST',
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(`已生成 Ingredient 参考定妆图（引擎：${res.model}）。`);
                  })
                }
                onGenerateAllIngredients={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/ingredients/generate-all`, {
                      method: 'POST',
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(
                      `全员定妆照已永久锁定到 Cloudflare R2（新生成 ${res.generatedCount} 张，保留已有 ${res.skippedCount} 张）。`,
                    );
                  })
                }
                onImportToGlobalVault={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${encodeURIComponent(project.id)}/global-assets/import`, {
                      method: 'POST',
                    });
                    setGlobalAssets(res.assets || []);
                    setProject(res.project);
                    setToast(`已收录进全局资产库（新增 ${res.importedCount} 项，同步 ${res.updatedCount} 项），跨集可直接复用！`);
                  })
                }
                onBindGlobalAsset={(assetId) =>
                  runAction('已从全局资产库引用到本集（自动同步 R2 定妆照与固定声线）！', async () => {
                    const res = await apiRequest(
                      `/api/projects/${encodeURIComponent(project.id)}/global-assets/${encodeURIComponent(assetId)}/bind`,
                      { method: 'POST' },
                    );
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                  })
                }
                onOpenGlobalVault={() => setStage('assets')}
                onGenerateSeasonArc={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/series/generate-arc`, {
                      method: 'POST',
                      body: JSON.stringify({ totalEpisodes: 6 }),
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(`已生成 6 集全季大纲与连续性记忆账本（引擎：${res.model}）。`);
                  })
                }
                onNextStage={() => setStage('director')}
              />
            )}

            {stage === 'director' && (
              <DirectorStage
                project={project}
                busy={busy}
                onSaveProject={handleSaveProject}
                onRunConception={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/director/conception`, { method: 'POST' });
                    setProject(res.project);
                    setToast(`已生成整片导演视听总构思与剧本审阅（引擎：${res.model}）。`);
                  })
                }
                onRunStoryboard={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/director/storyboard`, { method: 'POST' });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(`已按导演方案拆解为 ${res.project.storyboard.length} 个连续分镜（引擎：${res.model}）。`);
                  })
                }
                onSelectShotInProduction={(idx) => {
                  setSelectedShotIndex(idx);
                  setStage('production');
                }}
                onNextStage={() => setStage('production')}
              />
            )}

            {stage === 'production' && (
              <ProductionStage
                project={project}
                selectedShotIndex={selectedShotIndex}
                onSelectShotIndex={setSelectedShotIndex}
                batch={batch}
                busy={busy}
                continuityReport={continuityReport}
                onSaveProject={handleSaveProject}
                onGenerateKeyframe={(idx, slot) =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/shots/${idx}/keyframe`, {
                      method: 'POST',
                      body: JSON.stringify({ slot }),
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(`第 ${idx + 1} 镜${slot === 'start' ? '首帧' : '尾帧'}已生成（引擎：${res.model}）。`);
                  })
                }
                onGenerateTake={(idx) =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/shots/${idx}/take`, { method: 'POST' });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(`第 ${idx + 1} 镜动态视频 Take 已渲染归档（引擎：${res.take.model}）。`);
                  })
                }
                onUploadShotMedia={(idx, payload) =>
                  runAction('外部素材已导入并绑定至当前分镜。', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/shots/${idx}/upload`, {
                      method: 'POST',
                      body: JSON.stringify(payload),
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                  })
                }
                onStartBatch={async (onlyMissing) => {
                  const targets = onlyMissing
                    ? project.storyboard
                        .map((s, i) => (!s.activeTakeArtifactId && !s.startFrameArtifactId ? i : -1))
                        .filter((i) => i >= 0)
                    : project.storyboard.map((_, i) => i);
                  if (!targets.length) {
                    setToast('所有镜头均已具备素材，无需补全。');
                    return;
                  }
                  const fmtTime = () => new Date().toTimeString().slice(0, 8);
                  const batchId = `client_batch_${Date.now().toString(36)}`;
                  let curProj = project;
                  let curJob: BatchJobState = {
                    id: batchId,
                    projectId: project.id,
                    status: 'running',
                    targetShotIndices: targets,
                    completedShotIndices: [],
                    currentShotIndex: targets[0],
                    generateKeyframesFirst: true,
                    logs: [
                      {
                        time: fmtTime(),
                        level: 'info',
                        message: `逐镜全速制片队列已启动，共 ${targets.length} 个目标镜头（每镜独立 HTTP 请求，Cloud Run 100% 满速 CPU，已完成的云端 AI 视频自动跳过）。`,
                      },
                    ],
                    startedAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  };
                  setError('');
                  setBatch({ ...curJob });

                  const pushLog = (level: 'info' | 'warn' | 'error' | 'ok', message: string) => {
                    curJob = {
                      ...curJob,
                      logs: [...(curJob.logs || []), { time: fmtTime(), level, message }].slice(-50),
                      updatedAt: new Date().toISOString(),
                    };
                    setBatch({ ...curJob });
                  };

                  for (const idx of targets) {
                    curJob = { ...curJob, currentShotIndex: idx, updatedAt: new Date().toISOString() };
                    setBatch({ ...curJob });
                    setSelectedShotIndex(idx);

                    const shot = curProj.storyboard[idx];
                    if (!shot) continue;

                    const activeTake = shot.takes.find((t) => t.artifactId === shot.activeTakeArtifactId);
                    if (shot.activeTakeArtifactId && activeTake?.sourceMode === 'live_ai') {
                      pushLog(
                        'ok',
                        `第 ${idx + 1} 镜已有云端 AI 视频（${activeTake.model}），自动保留跳过（如需重拍请点单镜重生成）。`,
                      );
                      curJob = { ...curJob, completedShotIndices: [...curJob.completedShotIndices, idx] };
                      setBatch({ ...curJob });
                      continue;
                    }

                    try {
                      if (shot.productionRoute !== 'motion_svg' && !shot.startFrameArtifactId) {
                        pushLog('info', `第 ${idx + 1} 镜：正在生成首帧参考图…`);
                        const kfRes = await apiRequest(`/api/projects/${curProj.id}/shots/${idx}/keyframe`, {
                          method: 'POST',
                          body: JSON.stringify({ slot: 'start' }),
                        });
                        curProj = kfRes.project;
                        setProject(curProj);
                        setArtifacts(kfRes.artifacts || []);
                        pushLog(
                          kfRes.sourceMode === 'live_ai' ? 'ok' : 'warn',
                          `第 ${idx + 1} 镜首帧完成（引擎：${kfRes.model}）。`,
                        );
                      }

                      pushLog('info', `第 ${idx + 1} 镜：正在渲染动态视频 Take (.mp4)…`);
                      const takeRes = await apiRequest(`/api/projects/${curProj.id}/shots/${idx}/take`, {
                        method: 'POST',
                      });
                      curProj = takeRes.project;
                      setProject(curProj);
                      setArtifacts(takeRes.artifacts || []);
                      pushLog(
                        takeRes.take?.sourceMode === 'live_ai' ? 'ok' : 'warn',
                        `第 ${idx + 1} 镜动态视频已完成并永久写入云端（引擎：${takeRes.take?.model || 'video'}，时长 ${takeRes.take?.durationSec || shot.durationSec}s）。`,
                      );
                      curJob = { ...curJob, completedShotIndices: [...curJob.completedShotIndices, idx] };
                      setBatch({ ...curJob });
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : 'SHOT_FAILED';
                      pushLog('warn', `第 ${idx + 1} 镜生成受阻已跳过（可单独重试）：${msg.slice(0, 180)}`);
                    }
                  }

                  curJob = {
                    ...curJob,
                    status: 'completed',
                    currentShotIndex: null,
                    updatedAt: new Date().toISOString(),
                  };
                  setBatch({ ...curJob });
                  pushLog('ok', `全部 ${targets.length} 个镜头制作完成！可前往「04 · 合成精剪」一键合成母版。`);
                  setToast('批量镜头制片全部完成并已永久保存到云端！');
                }}
                onRunContinuityReview={() =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/continuity-review`, { method: 'POST' });
                    setProject(res.project);
                    setContinuityReport(res.report);
                  })
                }
                onGenerateNarration={(autoFit) =>
                  runAction('已生成整片连续配音音轨与 SRT 字幕。', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/audio/narration`, {
                      method: 'POST',
                      body: JSON.stringify({ autoFitTimeline: autoFit }),
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                  })
                }
                onGenerateScore={() =>
                  runAction('已生成并归档原创电影配乐。', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/audio/score`, { method: 'POST' });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                  })
                }
                onUploadScore={(payload) =>
                  runAction('已导入自定义配乐音轨并绑定至当前影片。', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/audio/score/upload`, {
                      method: 'POST',
                      body: JSON.stringify(payload),
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                  })
                }
                onNextStage={() => setStage('compositor')}
              />
            )}

            {stage === 'compositor' && (
              <CompositorStage
                project={project}
                artifacts={artifacts}
                busy={busy}
                onSaveProject={handleSaveProject}
                onComposeMaster={(hq) =>
                  runAction('', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/compose`, {
                      method: 'POST',
                      body: JSON.stringify({ highQuality: hq, autoPrepareMissing: true }),
                    });
                    setProject(res.project);
                    setArtifacts(res.artifacts || []);
                    setToast(
                      `成片母版 v${res.manifest.revision} 合成完毕（时长 ${res.manifest.durationSec}s，复用缓存 ${res.manifest.segmentsReused} 段，新渲染 ${res.manifest.segmentsRendered} 段）。`,
                    );
                  })
                }
                onRestoreRun={(runId) =>
                  runAction('已将该历史母版快照回载至当前分镜工作区。', async () => {
                    const res = await apiRequest(`/api/projects/${project.id}/runs/${runId}/restore`, {
                      method: 'POST',
                    });
                    setProject(res.project);
                  })
                }
                onJumpToShot={(idx) => {
                  setSelectedShotIndex(idx);
                  setStage('production');
                }}
              />
            )}
          </>
        ) : (
          <div className="panel">正在初始化 FlowStage 制片工作室…</div>
        )}
      </main>

      {/* NEW FILM PROJECT MODAL */}
      {showNewProject && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="新建影片项目">
          <div className="modal-card stack-md">
            <h3 className="section-title">新建 AI 电影制片项目</h3>
            <label className="field-label">
              影片名称
              <input
                id="input-new-project-title"
                className="input"
                placeholder="例如：山谷回响 · Echoes of Light"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </label>
            <div className="grid-2">
              <label className="field-label">
                画幅构图
                <select className="select" value={newAspect} onChange={(e) => setNewAspect(e.target.value as AspectRatio)}>
                  <option value="16:9">16:9 横屏宽银幕</option>
                  <option value="9:16">9:16 竖屏短片</option>
                </select>
              </label>
              <label className="field-label">
                目标总长 (秒)
                <input
                  className="input mono"
                  type="number"
                  min={12}
                  max={180}
                  value={newDuration}
                  onChange={(e) => setNewDuration(Number(e.target.value) || 24)}
                />
              </label>
            </div>
            <label className="field-label">
              故事创意或文章原稿
              <textarea
                className="textarea"
                rows={4}
                placeholder="描述影片想表达的故事、意象、角色或核心主题..."
                value={newPremise}
                onChange={(e) => setNewPremise(e.target.value)}
              />
            </label>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setShowNewProject(false)}>
                取消
              </button>
              <button
                id="btn-confirm-new-project"
                type="button"
                className="btn btn-primary"
                disabled={!newTitle.trim() || busy}
                onClick={() => void handleCreateProject()}
              >
                创建并进入编剧台
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI DIRECTOR AUTO-PILOT MODAL */}
      {showAutoPilot && (
        <AutoPilotModal
          activeProject={project}
          onClose={() => setShowAutoPilot(false)}
          onCompleted={async (projId, openStage) => {
            const list = await apiRequest('/api/projects');
            setProjects(list.items || []);
            await loadProjectDetail(projId);
            setShowAutoPilot(false);
            setStage(openStage);
            setToast('AI 导演 Auto-Pilot 已通过 MCP 工具链完成全流程制片。');
          }}
        />
      )}
    </div>
  );
};
