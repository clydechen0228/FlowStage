export const creativeStages = [
  ['writer', '编剧叙事与角色世界观'],
  ['director', 'Google Flow 导演视听与机位调度'],
  ['art', '镜头美术、首尾关键帧与角色连续性'],
  ['motion', '可编程矢量动态图形编排'],
  ['review', '跨镜头连续性与视听审片'],
] as const;

export type CreativeStage = (typeof creativeStages)[number][0];

export interface CreativeSkill {
  id: string;
  name: string;
  enabled: boolean;
  source: string;
  instructions: string;
}

export interface CreativeSkillsConfig {
  skills: CreativeSkill[];
  bindings: Record<CreativeStage, string>;
}

export const defaultCreativeSkills: CreativeSkillsConfig = {
  skills: [
    {
      id: 'story-world-architect',
      name: '电影编剧与 Flow Ingredients 设定师',
      enabled: true,
      source: 'https://flow.google.com/',
      instructions:
        '从用户输入提炼具有电影张力的 Logline、三幕节拍表（开场钩子 / 情绪或冲突递进 / 余韵收束）与自然口语化台词/旁白。严格按每秒约 4.2 个汉字控制口播字数，留出呼吸气口。同时提取可跨镜头复用的 Google Flow Ingredients（角色外貌服装细节、核心场景空间与光线、关键道具、视觉母题），确保后续生图与 Veo 视频在多镜头间保持人物与世界观一致。',
    },
    {
      id: 'google-flow-veo-director',
      name: 'Google Flow & Veo 3.1 导演调度规范',
      enabled: true,
      source: 'https://deepmind.google/models/veo/',
      instructions:
        '站在电影导演视角，先确立整片色彩剧本（提供明确 Hex 色板）、镜头语言、声音弧线与转场逻辑，再拆分为时间码从 00:00 严格连续的分镜。每个镜头的 visualScene 只写摄影机能拍到的物理主体、构图、光线、材质与动作，绝不把字幕、排版或音乐指令写进画面描述。合理交替景别（全景建立空间、中近景承载人物动作、微距特写捕捉情绪细节），并为每镜指定 Google Flow 可执行机位（Dolly In/Out、Pan、Tracking、Orbit、Static）与制作通路。',
    },
    {
      id: 'ingredient-continuity-art',
      name: '首尾帧锁型与角色连续性美术指导',
      enabled: true,
      source: 'https://github.com/GoogleCloudPlatform/genmedia-creative-studio',
      instructions:
        '执行已确认的导演方案，将当前分镜转化为 Nano Banana 关键帧与 Veo 3.1 动态提示词。显式注入本镜绑定 Ingredient 的外貌/服装/环境锚点，声明人物身体与地面、桌椅的真实重力接触，避免悬浮或无意义晃动。严禁在画面中生成任何文字、字幕、水印、拼贴海报边框或标志；所有屏幕文字由后期合成轨独立渲染。',
    },
    {
      id: 'frame-svg-motion',
      name: '逐帧确定性矢量动态图形 (24fps)',
      enabled: true,
      source: 'https://www.remotion.dev/docs/ai/skills',
      instructions:
        '动画完全由 frame、frames、fps=24 确定性表达式驱动，可精确寻帧且预览与 FFmpeg 导出帧级一致。使用有明确叙事隐喻的几何结构、空间层次与克制的标题排版，字号不小于 28，全部文本在 25%/50%/75% 时间点均处于安全边距内，开场、展开与收束节奏清晰。',
    },
    {
      id: 'cinema-continuity-reviewer',
      name: '连续性与声画同步审片监督',
      enabled: true,
      source: '',
      instructions:
        '逐镜核查角色外观一致性、视线与运动方向匹配、相邻景别跳跃合理性、口播时长是否超出镜头预算、字幕与画面安全区是否冲突。给出可立即落地的镜头级修订建议，不将未实际渲染或未核验的镜头标记为通过。',
    },
  ],
  bindings: {
    writer: 'story-world-architect',
    director: 'google-flow-veo-director',
    art: 'ingredient-continuity-art',
    motion: 'frame-svg-motion',
    review: 'cinema-continuity-reviewer',
  },
};

export function validateCreativeSkills(value: unknown): CreativeSkillsConfig {
  const v = value as CreativeSkillsConfig;
  if (!v || !Array.isArray(v.skills) || v.skills.length > 40 || !v.bindings) {
    throw new Error('INVALID_CREATIVE_SKILLS');
  }
  const ids = new Set<string>();
  const skills = v.skills.map((s) => {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !/^[a-z0-9_-]{1,70}$/.test(s.id) ||
      ids.has(s.id) ||
      typeof s.name !== 'string' ||
      !s.name.trim() ||
      s.name.length > 100 ||
      typeof s.instructions !== 'string' ||
      !s.instructions.trim() ||
      s.instructions.length > 16000 ||
      typeof s.enabled !== 'boolean' ||
      typeof s.source !== 'string' ||
      s.source.length > 500 ||
      (s.source && !/^https?:\/\//.test(s.source))
    ) {
      throw new Error('INVALID_CREATIVE_SKILLS');
    }
    ids.add(s.id);
    return {
      id: s.id,
      name: s.name.trim(),
      enabled: s.enabled,
      source: s.source.trim(),
      instructions: s.instructions.trim(),
    };
  });

  const bindings = {} as Record<CreativeStage, string>;
  for (const [stage] of creativeStages) {
    const id = v.bindings[stage] || '';
    if (typeof id !== 'string' || (id && !skills.some((s) => s.id === id && s.enabled))) {
      throw new Error('INVALID_CREATIVE_BINDING');
    }
    bindings[stage] = id;
  }
  return { skills, bindings };
}

export function creativeGuidance(
  snapshot: { version: number; configuration: CreativeSkillsConfig } | undefined,
  stage: CreativeStage,
): string {
  if (!snapshot) return '';
  const id = snapshot.configuration.bindings[stage];
  const skill = snapshot.configuration.skills.find((s) => s.id === id && s.enabled);
  if (!skill) return '';
  return `\n[CREATIVE SKILL GUIDANCE · v${snapshot.version} · ${skill.name}]\n${skill.instructions}\n(User edits and output JSON schema take precedence over stylistic suggestions.)\n`;
}
