import React, { useState } from 'react';
import { ArrowRight, BookOpen, Image as ImageIcon, Plus, Save, Sparkles, Trash2, Users } from 'lucide-react';
import {
  estimateSpokenSeconds,
  type AspectRatio,
  type FilmGenre,
  type FilmPacing,
  type FlowIngredient,
  type StudioProject,
} from '../sharedProxy';

const GENRE_LABELS: Record<FilmGenre, string> = {
  narrative_short: '电影剧情短片 Narrative Short',
  brand_film: '品牌视觉微电影 Brand Film',
  knowledge_essay: '深度视觉散文 / 知识叙事',
  product_cinema: '质感器物电影 Product Cinema',
  motion_poem: '动态图形诗篇 Motion Poem',
};

const KIND_LABELS: Record<FlowIngredient['kind'], string> = {
  character: '角色 Character',
  location: '场景 Location',
  prop: '道具 Prop',
  style: '视觉母题 Style',
};

export const ScreenwriterStage: React.FC<{
  project: StudioProject;
  busy: boolean;
  onSaveProject: (next: StudioProject) => Promise<void>;
  onRunScreenwriter: () => Promise<void>;
  onGenerateIngredientImage: (ingredientId: string) => Promise<void>;
  onNextStage: () => void;
}> = ({ project, busy, onSaveProject, onRunScreenwriter, onGenerateIngredientImage, onNextStage }) => {
  const [generatingIngId, setGeneratingIngId] = useState('');
  const speech = estimateSpokenSeconds(project.screenplay.fullScript);
  const overBudget = speech.estimatedSec > project.targetDurationSec * 1.08;

  const updateField = <K extends keyof StudioProject>(key: K, val: StudioProject[K]) => {
    void onSaveProject({ ...project, [key]: val });
  };

  const updateScreenplay = (patch: Partial<StudioProject['screenplay']>) => {
    void onSaveProject({
      ...project,
      screenplay: { ...project.screenplay, ...patch, updatedAt: new Date().toISOString() },
    });
  };

  const addIngredient = () => {
    const nextIng: FlowIngredient = {
      id: `ing_${Date.now().toString(36)}`,
      kind: 'character',
      name: '新设定角色 / 场景',
      summary: '在此填写角色或空间的核心身份特征',
      visualPrompt: 'Cinematic medium portrait, consistent lighting, natural skin and fabric texture, 35mm lens',
      continuityRules: '跨镜头保持服装色彩与主光源方向一致',
    };
    updateScreenplay({ ingredients: [...project.screenplay.ingredients, nextIng] });
  };

  const patchIngredient = (idx: number, patch: Partial<FlowIngredient>) => {
    const list = [...project.screenplay.ingredients];
    list[idx] = { ...list[idx], ...patch };
    updateScreenplay({ ingredients: list });
  };

  const removeIngredient = (idx: number) => {
    const list = project.screenplay.ingredients.filter((_, i) => i !== idx);
    updateScreenplay({ ingredients: list });
  };

  return (
    <div className="studio-split" id="stage-screenwriter">
      {/* LEFT: CREATIVE BRIEF & AI WRITER LAUNCHER */}
      <aside className="panel stack-md">
        <div>
          <h2 className="section-title">
            <BookOpen size={18} color="var(--accent-amber)" />
            01 · 编剧立项与时长预算
          </h2>
          <p className="section-desc">
            输入故事创意、文章长稿或品牌母题，AI 编剧将结合当前「编剧叙事 Skill」提炼三幕节拍表、自然语速剧本，以及适配
            Google Flow 的角色/场景 Ingredients 设定集。
          </p>
        </div>

        <label className="field-label">
          影片标题
          <input
            id="input-project-title"
            className="input"
            value={project.title}
            onChange={(e) => updateField('title', e.target.value)}
          />
        </label>

        <div className="grid-2">
          <label className="field-label">
            影片类型
            <select
              className="select"
              value={project.genre}
              onChange={(e) => updateField('genre', e.target.value as FilmGenre)}
            >
              {Object.entries(GENRE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            成片画幅
            <select
              id="select-project-aspect"
              className="select"
              value={project.aspectRatio}
              onChange={(e) => updateField('aspectRatio', e.target.value as AspectRatio)}
            >
              <option value="16:9">16:9 横屏电影构图</option>
              <option value="9:16">9:16 竖屏短片构图</option>
            </select>
          </label>
        </div>

        <div className="grid-2">
          <label className="field-label">
            目标总时长 (秒)
            <input
              className="input mono"
              type="number"
              min={12}
              max={180}
              step={2}
              value={project.targetDurationSec}
              onChange={(e) => updateField('targetDurationSec', Math.max(12, Math.min(180, Number(e.target.value) || 24)))}
            />
          </label>
          <label className="field-label">
            单镜基准时长 (秒)
            <select
              className="select mono"
              value={project.targetShotSec}
              onChange={(e) => updateField('targetShotSec', Number(e.target.value))}
            >
              <option value={5}>5 秒 (快节奏)</option>
              <option value={6}>6 秒 (Veo 黄金时长)</option>
              <option value={8}>8 秒 (Veo 标准单镜)</option>
              <option value={10}>10 秒 (舒缓长镜头)</option>
            </select>
          </label>
        </div>

        <label className="field-label">
          叙事呼吸节奏
          <select
            className="select"
            value={project.pacing}
            onChange={(e) => updateField('pacing', e.target.value as FilmPacing)}
          >
            <option value="contemplative">舒缓留白 · 强调环境情绪与呼吸停顿</option>
            <option value="balanced">均衡叙事 · 经典电影起承转合</option>
            <option value="dynamic">紧凑张力 · 高信息密度与利落剪辑</option>
          </select>
        </label>

        <label className="field-label">
          故事创意 / 原始长文素材
          <textarea
            id="textarea-project-premise"
            className="textarea"
            rows={6}
            value={project.premise}
            placeholder="输入故事梗概、散文段落或产品核心意象..."
            onChange={(e) => updateField('premise', e.target.value)}
          />
        </label>

        <button
          id="btn-run-screenwriter"
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void onRunScreenwriter()}
        >
          <Sparkles size={15} />
          {busy ? 'AI 编剧创作中…' : 'AI 生成三幕剧本与 Ingredients 设定'}
        </button>

        <div className="panel-inset stack-sm">
          <div className="row-between">
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>口播语速时长预算表</span>
            <span className={`badge mono ${overBudget ? 'badge-rose' : 'badge-jade'}`}>
              {speech.charCount} 字 · 约 {speech.estimatedSec}s / 目标 {project.targetDurationSec}s
            </span>
          </div>
          <p style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            按电影自然语速（约 4 字/秒）测算。{overBudget ? '当前台词略超目标时长，建议精简或调高总时长。' : '留有充裕环境音与画面呼吸空间。'}
          </p>
        </div>

        <button id="btn-goto-director" type="button" className="btn btn-secondary" onClick={onNextStage}>
          进入 02 · 导演台拆镜调度
          <ArrowRight size={14} />
        </button>
      </aside>

      {/* RIGHT: SCREENPLAY EDITOR & GOOGLE FLOW INGREDIENTS BIBLE */}
      <div className="stack-lg">
        <section className="panel stack-md">
          <div className="panel-header" style={{ marginBottom: 4 }}>
            <div>
              <h3 className="section-title">剧本核心立意与三幕节拍表 (Beat Sheet)</h3>
              {project.screenplay.generatedBy && (
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }} className="mono">
                  生成引擎：{project.screenplay.generatedBy}
                </span>
              )}
            </div>
          </div>

          <label className="field-label">
            一句话故事核 (Logline)
            <input
              className="input"
              value={project.screenplay.logline}
              onChange={(e) => updateScreenplay({ logline: e.target.value })}
            />
          </label>

          <div className="grid-2">
            <label className="field-label">
              核心主题 (Theme)
              <input
                className="input"
                value={project.screenplay.theme}
                onChange={(e) => updateScreenplay({ theme: e.target.value })}
              />
            </label>
            <label className="field-label">
              情绪弧线 (Emotional Arc)
              <input
                className="input"
                value={project.screenplay.emotionalArc}
                onChange={(e) => updateScreenplay({ emotionalArc: e.target.value })}
              />
            </label>
          </div>

          <div className="grid-3">
            {project.screenplay.acts.map((act, idx) => (
              <div key={idx} className="panel-inset stack-sm">
                <div className="row-between">
                  <span className="badge badge-amber">{act.act}</span>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    ~{act.targetSeconds}s
                  </span>
                </div>
                <input
                  className="input"
                  style={{ fontWeight: 600 }}
                  value={act.beatTitle}
                  onChange={(e) => {
                    const acts = [...project.screenplay.acts];
                    acts[idx] = { ...act, beatTitle: e.target.value };
                    updateScreenplay({ acts });
                  }}
                />
                <textarea
                  className="textarea"
                  rows={3}
                  value={act.summary}
                  onChange={(e) => {
                    const acts = [...project.screenplay.acts];
                    acts[idx] = { ...act, summary: e.target.value };
                    updateScreenplay({ acts });
                  }}
                />
              </div>
            ))}
          </div>

          <label className="field-label">
            完整编剧口播 / 对白定稿（独立于分镜保存，每行对应一个叙事节拍）
            <textarea
              id="textarea-full-script"
              className="textarea"
              rows={6}
              value={project.screenplay.fullScript}
              onChange={(e) => updateScreenplay({ fullScript: e.target.value })}
            />
          </label>
        </section>

        {/* GOOGLE FLOW INGREDIENTS / WORLD & CAST BIBLE */}
        <section className="panel stack-md">
          <div className="row-between">
            <div>
              <h3 className="section-title">
                <Users size={17} color="var(--accent-amber)" />
                Google Flow Ingredients · 角色、场景与道具锁型设定集 ({project.screenplay.ingredients.length})
              </h3>
              <p className="section-desc">
                先生成角色与核心空间的参考定妆图，后续分镜生成首尾帧或调用 Veo 3.1 时会自动作为多模态参考注入，解决跨镜头人物变脸与环境跳戏。
              </p>
            </div>
            <button id="btn-add-ingredient" type="button" className="btn btn-secondary btn-sm" onClick={addIngredient}>
              <Plus size={14} />
              新增 Ingredient
            </button>
          </div>

          <div className="grid-2">
            {project.screenplay.ingredients.map((ing, idx) => (
              <article key={ing.id} className="panel-inset stack-sm">
                <div className="row-between">
                  <select
                    className="select"
                    style={{ width: 145, padding: '4px 8px', fontSize: 12 }}
                    value={ing.kind}
                    onChange={(e) => patchIngredient(idx, { kind: e.target.value as FlowIngredient['kind'] })}
                  >
                    {Object.entries(KIND_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <div className="row-wrap">
                    <button
                      id={`btn-gen-ing-${idx}`}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || generatingIngId === ing.id}
                      onClick={async () => {
                        setGeneratingIngId(ing.id);
                        try {
                          await onGenerateIngredientImage(ing.id);
                        } finally {
                          setGeneratingIngId('');
                        }
                      }}
                    >
                      <ImageIcon size={13} />
                      {generatingIngId === ing.id ? '生成中…' : ing.artifactId ? '重做设定图' : '生成设定图'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label="删除设定"
                      onClick={() => removeIngredient(idx)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {ing.artifactId && (
                  <div className="monitor-frame" style={{ maxHeight: 190 }}>
                    <img src={`/api/media/${ing.artifactId}`} alt={ing.name} loading="lazy" />
                  </div>
                )}

                <input
                  className="input"
                  style={{ fontWeight: 700 }}
                  value={ing.name}
                  placeholder="角色 / 场景名称"
                  onChange={(e) => patchIngredient(idx, { name: e.target.value })}
                />
                <input
                  className="input"
                  value={ing.summary}
                  placeholder="简明特征概述"
                  onChange={(e) => patchIngredient(idx, { summary: e.target.value })}
                />
                <label className="field-label">
                  Nano Banana / Veo 视觉锚点 Prompt
                  <textarea
                    className="textarea mono"
                    style={{ fontSize: 12 }}
                    rows={2}
                    value={ing.visualPrompt}
                    onChange={(e) => patchIngredient(idx, { visualPrompt: e.target.value })}
                  />
                </label>
                <label className="field-label">
                  跨镜头连续性约束
                  <input
                    className="input"
                    style={{ fontSize: 12 }}
                    value={ing.continuityRules}
                    onChange={(e) => patchIngredient(idx, { continuityRules: e.target.value })}
                  />
                </label>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
