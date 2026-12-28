import React from 'react';
import { ArrowRight, Camera, Clapperboard, Film, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  CAMERA_CONTROLS,
  SHOT_SIZES,
  TRANSITION_CONTROLS,
  compileGoogleFlowVeoPrompt,
  normalizeContiguousStoryboard,
  type CameraMotionId,
  type ProductionRoute,
  type ShotTransition,
  type StoryboardShot,
  type StudioProject,
} from '../sharedProxy';

export const DirectorStage: React.FC<{
  project: StudioProject;
  busy: boolean;
  onSaveProject: (next: StudioProject) => Promise<void>;
  onRunConception: () => Promise<void>;
  onRunStoryboard: () => Promise<void>;
  onSelectShotInProduction: (shotIndex: number) => void;
  onNextStage: () => void;
}> = ({
  project,
  busy,
  onSaveProject,
  onRunConception,
  onRunStoryboard,
  onSelectShotInProduction,
  onNextStage,
}) => {
  const updateConception = (patch: Partial<StudioProject['conception']>) => {
    void onSaveProject({
      ...project,
      conception: { ...project.conception, ...patch, updatedAt: new Date().toISOString() },
    });
  };

  const patchShot = (idx: number, patch: Partial<StoryboardShot>) => {
    const nextShots = project.storyboard.map((s, i) => {
      if (i !== idx) return s;
      const merged = { ...s, ...patch };
      const veoPrompt = compileGoogleFlowVeoPrompt(
        merged,
        project.conception,
        project.screenplay.ingredients,
        project.aspectRatio,
      );
      return {
        ...merged,
        artDirection: {
          prompt: veoPrompt,
          negativePrompt: merged.artDirection?.negativePrompt || 'text, watermark, subtitle, border',
          veoFlowPrompt: veoPrompt,
          motionNotes: CAMERA_CONTROLS.find((c) => c.id === merged.cameraMotion)?.flowPrompt || '',
          lightingNotes: project.conception.colorPalette,
        },
      };
    });
    const norm = normalizeContiguousStoryboard(nextShots);
    void onSaveProject({ ...project, storyboard: norm.shots });
  };

  const addShot = () => {
    const idx = project.storyboard.length;
    const newShot: StoryboardShot = {
      id: `shot_manual_${Date.now().toString(36)}`,
      index: idx,
      timestamp: '00:00 - 00:06',
      durationSec: project.targetShotSec || 6,
      purpose: '新增叙事镜头',
      shotSize: 'MS 中景',
      cameraMotion: 'dolly-in',
      lens: '35mm Anamorphic f/2.0',
      transition: 'dissolve',
      productionRoute: project.conception.defaultRoute,
      ingredientIds: project.screenplay.ingredients.slice(0, 1).map((i) => i.id),
      visualScene: '中景展现主体与环境光影层次，镜头平稳推进。',
      spokenVoiceover: '在这里输入本镜的口播或角色台词。',
      onScreenText: '本镜屏幕主题字卡',
      soundEffect: '自然空间环境音',
      takes: [],
      continuityStatus: 'pending',
    };
    const norm = normalizeContiguousStoryboard([...project.storyboard, newShot]);
    void onSaveProject({ ...project, storyboard: norm.shots });
  };

  const removeShot = (idx: number) => {
    if (project.storyboard.length <= 1) return;
    const norm = normalizeContiguousStoryboard(project.storyboard.filter((_, i) => i !== idx));
    void onSaveProject({ ...project, storyboard: norm.shots });
  };

  const toggleIngredientOnShot = (shotIdx: number, ingId: string) => {
    const shot = project.storyboard[shotIdx];
    const exists = shot.ingredientIds.includes(ingId);
    const nextIds = exists ? shot.ingredientIds.filter((x) => x !== ingId) : [...shot.ingredientIds, ingId];
    patchShot(shotIdx, { ingredientIds: nextIds });
  };

  const totalSec = project.storyboard.reduce((a, s) => a + s.durationSec, 0);

  return (
    <div className="stack-lg" id="stage-director">
      {/* STEP 2A: HOLISTIC DIRECTOR CONCEPTION */}
      <section className="panel stack-md">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">
              <Clapperboard size={18} color="var(--accent-amber)" />
              02 · 导演视听总构思 (Director Conception)
            </h2>
            <p className="section-desc">
              先确立全片统一的色彩剧本、镜头运动哲学、声音设计弧线与默认生成通路，再进行连续时间码分镜拆解。
            </p>
          </div>
          <div className="row-wrap">
            <button
              id="btn-run-conception"
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void onRunConception()}
            >
              <Sparkles size={14} />
              {busy ? '导演规划中…' : 'AI 生成整片导演构思'}
            </button>
            <button
              id="btn-run-storyboard"
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void onRunStoryboard()}
            >
              <Film size={14} />
              {busy ? '拆镜调度中…' : '按导演构思自动拆镜'}
            </button>
          </div>
        </div>

        <div className="grid-2">
          <label className="field-label">
            视觉总风格与摄影质感
            <textarea
              className="textarea"
              rows={2}
              value={project.conception.visualStyle}
              onChange={(e) => updateConception({ visualStyle: e.target.value })}
            />
          </label>
          <label className="field-label">
            <span className="row-between">
              <span>色彩剧本 (Color Script)</span>
              <span className="row-wrap" style={{ gap: 5 }}>
                {project.conception.hexSwatches.map((hex, i) => (
                  <span key={i} className="swatch-dot" style={{ background: hex }} title={hex} />
                ))}
              </span>
            </span>
            <textarea
              className="textarea"
              rows={2}
              value={project.conception.colorPalette}
              onChange={(e) => {
                const matches = e.target.value.match(/#[0-9a-fA-F]{6}/g);
                updateConception({
                  colorPalette: e.target.value,
                  ...(matches && matches.length >= 2 ? { hexSwatches: matches.slice(0, 5) } : {}),
                });
              }}
            />
          </label>
          <label className="field-label">
            镜头语言与机位调度规则
            <input
              className="input"
              value={project.conception.cameraLanguage}
              onChange={(e) => updateConception({ cameraLanguage: e.target.value })}
            />
          </label>
          <label className="field-label">
            剪辑与转场语法
            <input
              className="input"
              value={project.conception.transitionStyle}
              onChange={(e) => updateConception({ transitionStyle: e.target.value })}
            />
          </label>
          <label className="field-label">
            声音与原创配乐构想
            <input
              className="input"
              value={project.conception.musicDirection}
              onChange={(e) => updateConception({ musicDirection: e.target.value })}
            />
          </label>
          <label className="field-label">
            整片默认镜头制作通路
            <select
              className="select"
              value={project.conception.defaultRoute}
              onChange={(e) => updateConception({ defaultRoute: e.target.value as ProductionRoute })}
            >
              <option value="veo_video">Google Flow · Veo 3.1 原生动态视频</option>
              <option value="keyframes_video">Nano Banana 首帧 + 电影级受控运镜</option>
              <option value="motion_svg">24fps 可编程矢量动态图形 (Motion SVG)</option>
            </select>
          </label>
        </div>

        {project.conception.scriptReview && (
          <div className="panel-inset stack-sm">
            <strong style={{ fontSize: 12, color: 'var(--accent-amber)' }}>导演审本与连续性备忘</strong>
            <p style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>
              {project.conception.scriptReview}
            </p>
          </div>
        )}
      </section>

      {/* STEP 2B: STORYBOARD SHOT DECK */}
      <section className="panel stack-md">
        <div className="row-between">
          <div>
            <h3 className="section-title">
              <Camera size={17} color="var(--accent-amber)" />
              分镜调度台 · 共 {project.storyboard.length} 镜 · 连续总长{' '}
              <span className="mono" style={{ color: 'var(--accent-amber)' }}>
                {totalSec}s
              </span>
            </h3>
            <p className="section-desc">
              修改任意单镜秒数后，全片时间码从 <code className="mono">00:00</code> 自动重排保持无缝连续；点击任一镜「进入制片」可直达单镜生成台。
            </p>
          </div>
          <div className="row-wrap">
            <button id="btn-add-shot" type="button" className="btn btn-secondary btn-sm" onClick={addShot}>
              <Plus size={14} />
              新增分镜
            </button>
            <button id="btn-goto-production" type="button" className="btn btn-primary btn-sm" onClick={onNextStage}>
              进入 03 · 制作工坊
              <ArrowRight size={14} />
            </button>
          </div>
        </div>

        <div className="grid-2">
          {project.storyboard.map((shot, idx) => {
            const swatches = project.conception.hexSwatches;
            const isClose = /特写|近景|微距/.test(shot.shotSize);
            return (
              <article key={shot.id} className="panel-inset stack-sm" data-shot-index={idx}>
                <div className="row-between">
                  <div className="row-wrap">
                    <span className="badge badge-amber mono">SHOT {String(idx + 1).padStart(2, '0')}</span>
                    <span className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {shot.timestamp}
                    </span>
                    <span className="badge badge-neutral">{shot.shotSize}</span>
                  </div>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onSelectShotInProduction(idx)}
                    >
                      去制作本镜
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={project.storyboard.length <= 1}
                      onClick={() => removeShot(idx)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Rule-of-thirds composition wireframe or generated preview */}
                {shot.activeTakeArtifactId ? (
                  <div className="monitor-frame" style={{ maxHeight: 190 }}>
                    <video src={`/api/media/${shot.activeTakeArtifactId}`} controls preload="metadata" />
                  </div>
                ) : shot.startFrameArtifactId ? (
                  <div className="monitor-frame" style={{ maxHeight: 190 }}>
                    <img src={`/api/media/${shot.startFrameArtifactId}`} alt={`Shot ${idx + 1}`} />
                  </div>
                ) : (
                  <svg
                    viewBox="0 0 480 230"
                    role="img"
                    aria-label={`第 ${idx + 1} 镜三分法构图线框`}
                    style={{
                      width: '100%',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      background: swatches[0] || '#0d131a',
                    }}
                  >
                    <path
                      d="M160 0V230M320 0V230M0 76H480M0 153H480"
                      stroke={swatches[3] || '#f3ead8'}
                      strokeOpacity="0.14"
                      strokeDasharray="4 4"
                    />
                    <rect
                      x={isClose ? 115 : 155}
                      y={isClose ? 34 : 52}
                      width={isClose ? 250 : 170}
                      height={isClose ? 130 : 102}
                      rx="14"
                      fill={swatches[1] || '#d98a3c'}
                      fillOpacity="0.15"
                      stroke={swatches[1] || '#d98a3c'}
                      strokeOpacity="0.55"
                    />
                    <text x="240" y="96" textAnchor="middle" fill={swatches[1] || '#d98a3c'} fontSize="13" fontWeight="700">
                      {shot.shotSize} · {CAMERA_CONTROLS.find((c) => c.id === shot.cameraMotion)?.label}
                    </text>
                    <text x="240" y="122" textAnchor="middle" fill={swatches[3] || '#f3ead8'} fillOpacity="0.8" fontSize="12">
                      {(shot.visualScene || '').slice(0, 24)}…
                    </text>
                    <text x="240" y="204" textAnchor="middle" fill={swatches[3] || '#f3ead8'} fontSize="13">
                      {shot.onScreenText.slice(0, 22)}
                    </text>
                  </svg>
                )}

                <div className="grid-3">
                  <label className="field-label">
                    时长 (秒)
                    <input
                      className="input mono"
                      type="number"
                      min={2}
                      max={25}
                      value={shot.durationSec}
                      onChange={(e) => patchShot(idx, { durationSec: Number(e.target.value) || 6 })}
                    />
                  </label>
                  <label className="field-label">
                    景别 (Framing)
                    <select
                      className="select"
                      value={shot.shotSize}
                      onChange={(e) => patchShot(idx, { shotSize: e.target.value as StoryboardShot['shotSize'] })}
                    >
                      {SHOT_SIZES.map((sz) => (
                        <option key={sz} value={sz}>
                          {sz}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    生成通路
                    <select
                      className="select"
                      value={shot.productionRoute}
                      onChange={(e) => patchShot(idx, { productionRoute: e.target.value as ProductionRoute })}
                    >
                      <option value="veo_video">Veo 3.1 动态视频</option>
                      <option value="keyframes_video">首帧 + 电影运镜</option>
                      <option value="motion_svg">24fps 矢量动画</option>
                    </select>
                  </label>
                </div>

                <div className="grid-2">
                  <label className="field-label">
                    Google Flow 机位运镜
                    <select
                      className="select"
                      value={shot.cameraMotion}
                      onChange={(e) => patchShot(idx, { cameraMotion: e.target.value as CameraMotionId })}
                    >
                      {CAMERA_CONTROLS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    镜头衔接转场
                    <select
                      className="select"
                      value={shot.transition}
                      onChange={(e) => patchShot(idx, { transition: e.target.value as ShotTransition })}
                    >
                      {TRANSITION_CONTROLS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Ingredient binding pills */}
                {project.screenplay.ingredients.length > 0 && (
                  <div className="row-wrap">
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>锁定 Ingredients:</span>
                    {project.screenplay.ingredients.map((ing) => {
                      const active = shot.ingredientIds.includes(ing.id);
                      return (
                        <button
                          key={ing.id}
                          type="button"
                          className={`btn btn-sm ${active ? 'btn-primary' : 'btn-ghost'}`}
                          style={{ padding: '2px 8px', fontSize: 11.5 }}
                          onClick={() => toggleIngredientOnShot(idx, ing.id)}
                        >
                          {ing.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid-2">
                  <label className="field-label">
                    镜头连续性（尾帧接力）
                    <select
                      className="select"
                      value={shot.sceneContinuity || 'new_scene'}
                      onChange={(e) =>
                        patchShot(idx, {
                          sceneContinuity: e.target.value as 'continue_prev' | 'new_scene',
                        })
                      }
                    >
                      <option value="new_scene">新场景 / 独立构图</option>
                      <option value="continue_prev" disabled={idx === 0}>
                        同场景尾帧接力（自动抽上一镜尾帧锁定光影与站位）
                      </option>
                    </select>
                  </label>
                  <label className="field-label">
                    多人物空间站位与 180° 轴线
                    <input
                      className="input"
                      value={shot.characterBlocking || ''}
                      placeholder="例：前景左林默（侧身朝右）｜中景右教头（正面微惊）"
                      onChange={(e) => patchShot(idx, { characterBlocking: e.target.value })}
                    />
                  </label>
                </div>

                <label className="field-label">
                  纯画面摄影描述（仅写可见主体、光线与动作，不含字幕指令）
                  <textarea
                    className="textarea"
                    rows={2}
                    value={shot.visualScene}
                    onChange={(e) => patchShot(idx, { visualScene: e.target.value })}
                  />
                </label>

                <div className="grid-2">
                  <label className="field-label">
                    本镜口播 / 台词（单句）
                    <input
                      className="input"
                      value={shot.spokenVoiceover}
                      onChange={(e) => patchShot(idx, { spokenVoiceover: e.target.value })}
                    />
                  </label>
                  <label className="field-label">
                    屏幕叠字卡
                    <input
                      className="input"
                      value={shot.onScreenText}
                      onChange={(e) => patchShot(idx, { onScreenText: e.target.value })}
                    />
                  </label>
                </div>

                {/* Same-shot multi-character alternating dialogue turns */}
                <div className="stack-xs" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                  <div className="row-between">
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      同镜多角色交替对白（可选 · 支持单镜内双人问答与分声线配音）
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11.5 }}
                      onClick={() => {
                        const castNames = Object.keys(project.audio.voiceCast || {});
                        const defaultSpeaker =
                          castNames.find((n) => n !== '旁白') ||
                          project.screenplay.ingredients.find((i) => i.kind === 'character')?.name ||
                          '林默';
                        const nextTurns = [
                          ...(shot.dialogueTurns || []),
                          {
                            id: `turn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                            speaker: defaultSpeaker,
                            voiceId: project.audio.voiceCast?.[defaultSpeaker],
                            position: (shot.dialogueTurns?.length || 0) % 2 === 0 ? ('left' as const) : ('right' as const),
                            text: '',
                          },
                        ];
                        patchShot(idx, { dialogueTurns: nextTurns });
                      }}
                    >
                      <Plus size={12} />
                      新增角色对白轮次
                    </button>
                  </div>
                  {(shot.dialogueTurns || []).map((turn, tIdx) => {
                    const speakerOptions = Array.from(
                      new Set([
                        '旁白',
                        ...Object.keys(project.audio.voiceCast || {}),
                        ...project.screenplay.ingredients.filter((i) => i.kind === 'character').map((i) => i.name),
                      ]),
                    );
                    return (
                      <div key={turn.id} className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                        <select
                          className="select"
                          style={{ width: 96, padding: '4px 6px', fontSize: 11.5 }}
                          value={turn.speaker}
                          onChange={(e) => {
                            const sp = e.target.value;
                            const nextTurns = [...(shot.dialogueTurns || [])];
                            nextTurns[tIdx] = { ...turn, speaker: sp, voiceId: project.audio.voiceCast?.[sp] };
                            patchShot(idx, { dialogueTurns: nextTurns });
                          }}
                        >
                          {speakerOptions.map((sp) => (
                            <option key={sp} value={sp}>
                              {sp}
                            </option>
                          ))}
                        </select>
                        <select
                          className="select"
                          style={{ width: 74, padding: '4px 6px', fontSize: 11.5 }}
                          value={turn.position || 'center'}
                          onChange={(e) => {
                            const nextTurns = [...(shot.dialogueTurns || [])];
                            nextTurns[tIdx] = {
                              ...turn,
                              position: e.target.value as 'left' | 'center' | 'right' | 'offscreen',
                            };
                            patchShot(idx, { dialogueTurns: nextTurns });
                          }}
                        >
                          <option value="left">画左</option>
                          <option value="center">画中</option>
                          <option value="right">画右</option>
                          <option value="offscreen">画外</option>
                        </select>
                        <input
                          className="input"
                          style={{ flex: 1, minWidth: 140, padding: '4px 8px', fontSize: 12 }}
                          placeholder="输入该角色本镜台词…"
                          value={turn.text}
                          onChange={(e) => {
                            const nextTurns = [...(shot.dialogueTurns || [])];
                            nextTurns[tIdx] = { ...turn, text: e.target.value };
                            patchShot(idx, { dialogueTurns: nextTurns });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '2px 6px' }}
                          aria-label="删除对白轮次"
                          onClick={() => {
                            const nextTurns = (shot.dialogueTurns || []).filter((_, i) => i !== tIdx);
                            patchShot(idx, { dialogueTurns: nextTurns });
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
};
