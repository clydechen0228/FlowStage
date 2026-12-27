import {
  buildGoogleFlowScenebuilderPackage,
  composeProjectMasterVideo,
  createNewProject,
  generateIngredientReferenceImage,
  generateProjectNarration,
  generateProjectScore,
  generateShotKeyframe,
  generateShotVideoTake,
  getProject,
  listProjects,
  runContinuityReview,
  runDirectorConceptionStage,
  runDirectorStoryboardStage,
  runScreenwriterStage,
} from './orchestrator';
import { readModelConfiguration } from './modelService';

export const MCP_SERVER_INFO = {
  name: 'flowstage-genmedia-mcp',
  version: '1.0.0',
  protocolVersion: '2024-11-05',
  description:
    'FlowStage AI-Native Video Studio MCP Server (compatible with Google Cloud GenMedia veo / nanobanana / lyria / chirp3 / avtool workflows)',
};

export const MCP_TOOLS = [
  {
    name: 'flowstage_list_projects',
    description: 'List all video production projects in FlowStage Studio.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'flowstage_create_project',
    description: 'Create a new film/video project with premise, aspect ratio (16:9 or 9:16), and target duration.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        premise: { type: 'string' },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16'] },
        targetDurationSec: { type: 'number' },
      },
      required: ['title', 'premise'],
    },
  },
  {
    name: 'flowstage_write_screenplay',
    description: 'Stage 1 Screenwriter: generate logline, 3-act beat sheet, narration script, and Google Flow Ingredients.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'flowstage_direct_storyboard',
    description: 'Stage 2 Director: generate audiovisual conception and contiguous camera-controlled storyboard shots.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'genmedia_nanobanana_image',
    description: 'Generate a Google Flow Ingredient reference sheet or shot keyframe (start/end) via Nano Banana / Imagen.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        ingredientId: { type: 'string', description: 'Optional FlowIngredient ID' },
        shotIndex: { type: 'number', description: '0-based shot index when generating keyframe' },
        slot: { type: 'string', enum: ['start', 'end'] },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'genmedia_veo_video',
    description: 'Generate a moving video take for a storyboard shot via Veo 3.1, Keyframe Camera, or 24fps SVG Motion.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        shotIndex: { type: 'number' },
      },
      required: ['projectId', 'shotIndex'],
    },
  },
  {
    name: 'genmedia_chirp_tts',
    description: 'Synthesize continuous voiceover narration and sentence-aligned SRT subtitles via Gemini TTS / Chirp 3 HD.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        autoFitTimeline: { type: 'boolean' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'genmedia_lyria_music',
    description: 'Generate an original film musical score via Google Lyria or deterministic 4-mood cinema synthesizer.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'avtool_compose_timeline',
    description: 'Stage 4 AVTool FFmpeg Compositor: assemble multi-track video, xfade transitions, ducked score, and CJK subtitles into master H.264/AAC MP4.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        highQuality: { type: 'boolean' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'flowstage_export_google_flow_pack',
    description: 'Export a Google Flow (flow.google.com) Scenebuilder JSON package with Ingredients and Veo 3.1 camera prompts.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'flowstage_continuity_review',
    description: 'Run cross-shot continuity & spoken-pacing audit across the storyboard.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
];

export async function handleMcpJsonRpc(request: {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: any;
}): Promise<any> {
  const id = request.id ?? null;
  try {
    switch (request.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: MCP_SERVER_INFO.protocolVersion,
            capabilities: { tools: {}, resources: {} },
            serverInfo: { name: MCP_SERVER_INFO.name, version: MCP_SERVER_INFO.version },
          },
        };

      case 'notifications/initialized':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };

      case 'resources/list': {
        const projects = listProjects();
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: 'flowstage://config/models',
                name: 'FlowStage Active Model Bindings',
                mimeType: 'application/json',
              },
              ...projects.map((p) => ({
                uri: `flowstage://projects/${p.id}`,
                name: `Film Project: ${p.title}`,
                mimeType: 'application/json',
              })),
            ],
          },
        };
      }

      case 'resources/read': {
        const uri = String(request.params?.uri || '');
        if (uri === 'flowstage://config/models') {
          const cfg = readModelConfiguration();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(cfg, null, 2) }],
            },
          };
        }
        const match = /^flowstage:\/\/projects\/(.+)$/.exec(uri);
        if (match) {
          const proj = getProject(match[1]);
          if (!proj) throw new Error('PROJECT_NOT_FOUND');
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(proj, null, 2) }],
            },
          };
        }
        throw new Error(`UNKNOWN_RESOURCE_URI:${uri}`);
      }

      case 'tools/call': {
        const name = String(request.params?.name || '');
        const args = (request.params?.arguments || {}) as Record<string, any>;
        let payload: unknown;

        switch (name) {
          case 'flowstage_list_projects':
            payload = listProjects();
            break;
          case 'flowstage_create_project':
            payload = createNewProject(args);
            break;
          case 'flowstage_write_screenplay':
            payload = await runScreenwriterStage(String(args.projectId));
            break;
          case 'flowstage_direct_storyboard': {
            await runDirectorConceptionStage(String(args.projectId));
            payload = await runDirectorStoryboardStage(String(args.projectId));
            break;
          }
          case 'genmedia_nanobanana_image':
            if (args.ingredientId) {
              payload = await generateIngredientReferenceImage(String(args.projectId), String(args.ingredientId));
            } else {
              payload = await generateShotKeyframe(
                String(args.projectId),
                Number(args.shotIndex || 0),
                args.slot === 'end' ? 'end' : 'start',
              );
            }
            break;
          case 'genmedia_veo_video':
            payload = await generateShotVideoTake(String(args.projectId), Number(args.shotIndex || 0));
            break;
          case 'genmedia_chirp_tts':
            payload = await generateProjectNarration(String(args.projectId), Boolean(args.autoFitTimeline));
            break;
          case 'genmedia_lyria_music':
            payload = await generateProjectScore(String(args.projectId));
            break;
          case 'avtool_compose_timeline':
            payload = await composeProjectMasterVideo(String(args.projectId), {
              highQuality: Boolean(args.highQuality),
              autoPrepareMissing: true,
            });
            break;
          case 'flowstage_export_google_flow_pack':
            payload = buildGoogleFlowScenebuilderPackage(String(args.projectId));
            break;
          case 'flowstage_continuity_review':
            payload = await runContinuityReview(String(args.projectId));
            break;
          default:
            throw new Error(`UNKNOWN_MCP_TOOL:${name}`);
        }

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          },
        };
      }

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${request.method}` },
        };
    }
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : 'MCP_EXECUTION_ERROR',
      },
    };
  }
}
