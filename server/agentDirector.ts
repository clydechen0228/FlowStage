import { randomUUID } from 'node:crypto';
import { MCP_TOOLS, handleMcpJsonRpc } from './mcpServer';
import { getProject } from './orchestrator';
import { invokeTextOrNull, parseJsonResponse } from './providers';
import type { AspectRatio } from '../shared/studioTypes';

export interface AutoPilotStep {
  id: string;
  toolName: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'failed';
  argsSummary: string;
  resultSummary?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
}

export interface AutoPilotRunState {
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
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface StartAutoPilotInput {
  projectId?: string;
  title?: string;
  premise?: string;
  aspectRatio?: AspectRatio;
  targetDurationSec?: number;
  generateIngredients?: boolean;
  generateShotMedia?: boolean;
  generateAudio?: boolean;
  composeMaster?: boolean;
  highQuality?: boolean;
}

const activeRuns = new Map<string, AutoPilotRunState>();

export function getAutoPilotRun(runId: string): AutoPilotRunState | null {
  return activeRuns.get(runId) || null;
}

export function listAutoPilotRuns(): AutoPilotRunState[] {
  return Array.from(activeRuns.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
}

async function callMcpTool(name: string, args: Record<string, unknown>): Promise<any> {
  const rpc = await handleMcpJsonRpc({
    jsonrpc: '2.0',
    id: `agent_${Date.now()}`,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  if (rpc?.error) {
    throw new Error(rpc.error.message || `MCP_TOOL_FAILED:${name}`);
  }
  const text = rpc?.result?.content?.[0]?.text;
  if (!text) return rpc?.result;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function draftDirectorPlanNote(input: {
  title: string;
  premise: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
}): Promise<{ plannerModel: string; directorNote: string }> {
  try {
    const toolCatalog = MCP_TOOLS.map((t) => `- ${t.name}: ${t.description}`).join('\n');
    const ai = await invokeTextOrNull(
      'director_conception',
      `你是 FlowStage 的 AI 制片总导演 Agent。你可以调用以下 MCP 工具完成从编剧、分镜、素材生产、配音配乐到合成成片的全流程：\n${toolCatalog}\n请以简洁中文输出 JSON：{"directorNote": "一句话总导演执行思路（不超过80字）"}。`,
      `影片：《${input.title}》\n画幅：${input.aspectRatio}，目标时长：${input.targetDurationSec}秒\n创意：${input.premise}`,
      { json: true, temperature: 0.4, maxOutputTokens: 300 },
    );
    if (ai) {
      const parsed = parseJsonResponse<{ directorNote?: string }>(ai.text);
      if (parsed?.directorNote?.trim()) {
        return { plannerModel: ai.model, directorNote: parsed.directorNote.trim() };
      }
    }
  } catch {
    // Fall back gracefully to deterministic studio director note
  }
  return {
    plannerModel: 'flowstage-agent-orchestrator-v1',
    directorNote: `将通过 FlowStage MCP 工具链自动串联编剧、角色设定、导演拆镜、镜头生产、配音配乐与多轨母版合成。`,
  };
}

export async function startAutoPilotRun(input: StartAutoPilotInput): Promise<AutoPilotRunState> {
  const runId = `ap_${randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const existing = input.projectId ? getProject(input.projectId) : null;
  const mode: 'new_project' | 'existing_project' = existing ? 'existing_project' : 'new_project';

  const title = (input.title || existing?.title || 'AI 导演自动制片短片').trim();
  const premise = (input.premise || existing?.premise || '一段富有电影感与情感共鸣的视觉短片。').trim();
  const aspectRatio: AspectRatio = input.aspectRatio === '9:16' ? '9:16' : existing?.aspectRatio || '16:9';
  const targetDurationSec = Math.max(
    12,
    Math.min(120, Math.round(Number(input.targetDurationSec || existing?.targetDurationSec || 24))),
  );

  const generateIngredients = input.generateIngredients !== false;
  const generateShotMedia = input.generateShotMedia !== false;
  const generateAudio = input.generateAudio !== false;
  const composeMaster = input.composeMaster !== false;
  const highQuality = Boolean(input.highQuality);

  const initialSteps: AutoPilotStep[] = [];
  if (mode === 'new_project') {
    initialSteps.push({
      id: 'create_project',
      toolName: 'flowstage_create_project',
      label: '新建影片项目与时间线画幅',
      status: 'pending',
      argsSummary: `${title} · ${aspectRatio} · ${targetDurationSec}s`,
    });
  }
  initialSteps.push(
    {
      id: 'screenwriter',
      toolName: 'flowstage_write_screenplay',
      label: '编剧台 · 生成三幕剧本、口播稿与 Flow Ingredients',
      status: 'pending',
      argsSummary: '生成剧本与角色/场景资产清单',
    },
    {
      id: 'ingredients',
      toolName: 'genmedia_nanobanana_image',
      label: '资产工坊 · 批量生成核心角色/场景定妆参考图',
      status: generateIngredients ? 'pending' : 'skipped',
      argsSummary: generateIngredients ? '最多生成前 3 个核心 Ingredient 参考图' : '已按选项跳过',
    },
    {
      id: 'director',
      toolName: 'flowstage_direct_storyboard',
      label: '导演台 · 视听总构思与连续机位分镜拆解',
      status: 'pending',
      argsSummary: '自动拆镜并注入 Google Flow 运镜提示词',
    },
    {
      id: 'shot_media',
      toolName: 'genmedia_veo_video',
      label: '制作工坊 · 逐镜生成关键帧与动态视频 Take',
      status: generateShotMedia ? 'pending' : 'skipped',
      argsSummary: generateShotMedia ? '依次调用 nanobanana 首帧 + veo/动态镜头渲染' : '已按选项跳过',
    },
    {
      id: 'audio_tts',
      toolName: 'genmedia_chirp_tts',
      label: '声音工坊 · 生成连续口播配音与 SRT 字幕',
      status: generateAudio ? 'pending' : 'skipped',
      argsSummary: generateAudio ? 'Gemini TTS / Chirp 3 + 自动对齐时长' : '已按选项跳过',
    },
    {
      id: 'audio_music',
      toolName: 'genmedia_lyria_music',
      label: '声音工坊 · 生成原创电影配乐 (Lyria / 影院引擎)',
      status: generateAudio ? 'pending' : 'skipped',
      argsSummary: generateAudio ? '匹配影片情绪生成配乐轨' : '已按选项跳过',
    },
    {
      id: 'continuity',
      toolName: 'flowstage_continuity_review',
      label: '审片台 · 跨镜头连续性与口播语速核验',
      status: 'pending',
      argsSummary: '自动检查时间线与资产连贯性',
    },
    {
      id: 'compose',
      toolName: 'avtool_compose_timeline',
      label: '合成精剪 · FFmpeg 多轨母版合成 (H.264/AAC MP4)',
      status: composeMaster ? 'pending' : 'skipped',
      argsSummary: composeMaster ? (highQuality ? '高码率母版输出' : '标准成片输出') : '已按选项跳过',
    },
    {
      id: 'flow_pack',
      toolName: 'flowstage_export_google_flow_pack',
      label: 'Google Flow · 导出 Scenebuilder 工程包',
      status: 'pending',
      argsSummary: '打包 Ingredients 与 Veo 3.1 提示词清单',
    },
  );

  const state: AutoPilotRunState = {
    runId,
    status: 'running',
    mode,
    plannerModel: 'initializing',
    directorNote: '正在制定 AI 导演执行计划…',
    projectId: existing?.id || '',
    title,
    aspectRatio,
    targetDurationSec,
    steps: initialSteps,
    createdAt: now,
    updatedAt: now,
  };
  activeRuns.set(runId, state);

  const runStep = async (stepId: string, fn: () => Promise<string>) => {
    const step = state.steps.find((s) => s.id === stepId);
    if (!step || step.status === 'skipped') return;
    step.status = 'running';
    step.startedAt = new Date().toISOString();
    const t0 = Date.now();
    state.updatedAt = step.startedAt;
    try {
      const summary = await fn();
      step.status = 'done';
      step.resultSummary = summary;
      step.finishedAt = new Date().toISOString();
      step.durationMs = Date.now() - t0;
      state.updatedAt = step.finishedAt;
    } catch (err) {
      step.status = 'failed';
      step.error = err instanceof Error ? err.message : 'STEP_FAILED';
      step.finishedAt = new Date().toISOString();
      step.durationMs = Date.now() - t0;
      state.updatedAt = step.finishedAt;
      throw err;
    }
  };

  void (async () => {
    try {
      const plan = await draftDirectorPlanNote({ title, premise, aspectRatio, targetDurationSec });
      state.plannerModel = plan.plannerModel;
      state.directorNote = plan.directorNote;
      state.updatedAt = new Date().toISOString();

      // 1. Create project if needed
      if (mode === 'new_project') {
        await runStep('create_project', async () => {
          const created = await callMcpTool('flowstage_create_project', {
            title,
            premise,
            aspectRatio,
            targetDurationSec,
          });
          state.projectId = created.id;
          return `项目 ID: ${created.id}`;
        });
      }

      const projectId = state.projectId;

      // 2. Screenwriter
      await runStep('screenwriter', async () => {
        const res = await callMcpTool('flowstage_write_screenplay', { projectId });
        const ingCount = res?.project?.screenplay?.ingredients?.length || 0;
        return `生成三幕剧本与 ${ingCount} 项 Ingredients（引擎：${res?.model || 'studio'}）`;
      });

      // 3. Ingredients reference images (up to 3 core ingredients to stay fast & responsive)
      await runStep('ingredients', async () => {
        const proj = getProject(projectId);
        const ingredients = (proj?.screenplay?.ingredients || []).slice(0, 3);
        let done = 0;
        for (const ing of ingredients) {
          await callMcpTool('genmedia_nanobanana_image', { projectId, ingredientId: ing.id });
          done += 1;
        }
        return `已生成 ${done} 项核心资产定妆图`;
      });

      // 4. Director Conception + Storyboard
      await runStep('director', async () => {
        const res = await callMcpTool('flowstage_direct_storyboard', { projectId });
        const shotCount = res?.project?.storyboard?.length || 0;
        return `已拆解为 ${shotCount} 个连续机位分镜（引擎：${res?.model || 'studio'}）`;
      });

      // 5. Shot keyframes + video takes
      await runStep('shot_media', async () => {
        const proj = getProject(projectId);
        const total = proj?.storyboard?.length || 0;
        for (let i = 0; i < total; i += 1) {
          const step = state.steps.find((s) => s.id === 'shot_media');
          if (step) {
            step.argsSummary = `正在制作第 ${i + 1}/${total} 镜（首帧 + 动态视频）…`;
            state.updatedAt = new Date().toISOString();
          }
          await callMcpTool('genmedia_nanobanana_image', { projectId, shotIndex: i, slot: 'start' });
          await callMcpTool('genmedia_veo_video', { projectId, shotIndex: i });
        }
        return `已完成全部 ${total} 个镜头的首帧与动态视频 Take`;
      });

      // 6. Voiceover TTS (soft-continue if TTS provider is unconfigured)
      await runStep('audio_tts', async () => {
        const res = await callMcpTool('genmedia_chirp_tts', { projectId, autoFitTimeline: true });
        return res?.skipped
          ? '未配置 TTS 密钥，已生成 SRT 字幕轨并保持静音口播'
          : `配音完成（${res?.durationSec || '-'}s，引擎：${res?.model || 'studio'}）`;
      });

      // 7. Music score
      await runStep('audio_music', async () => {
        const res = await callMcpTool('genmedia_lyria_music', { projectId });
        return `配乐完成（${res?.durationSec || '-'}s，引擎：${res?.model || 'studio'}）`;
      });

      // 8. Continuity review
      await runStep('continuity', async () => {
        const res = await callMcpTool('flowstage_continuity_review', { projectId });
        return `连续性审片完成（引擎：${res?.model || 'studio'}）`;
      });

      // 9. Master compose
      await runStep('compose', async () => {
        const res = await callMcpTool('avtool_compose_timeline', { projectId, highQuality });
        state.masterArtifactId = res?.manifest?.outputArtifactId || res?.project?.latestMasterArtifactId;
        return `母版 v${res?.manifest?.revision || 1} 合成完成（${res?.manifest?.durationSec || '-'}s，SHA-256 已归档）`;
      });

      // 10. Google Flow Scenebuilder pack
      await runStep('flow_pack', async () => {
        const pack = await callMcpTool('flowstage_export_google_flow_pack', { projectId });
        state.googleFlowPackReady = true;
        return `已打包 ${pack?.ingredients?.length || 0} 项资产与 ${pack?.scenes?.length || 0} 个 Flow 场景`;
      });

      state.status = 'done';
      state.updatedAt = new Date().toISOString();
    } catch (err) {
      state.status = 'failed';
      state.error = err instanceof Error ? err.message : 'AUTOPILOT_FAILED';
      state.updatedAt = new Date().toISOString();
    }
  })();

  return state;
}
