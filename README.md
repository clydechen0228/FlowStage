# FlowStage — AI-Native Filmmaking & Video Orchestration Studio

FlowStage是从 `Scentora` 视频制造管线解耦、重构并全面升级的独立 **AI 原生视频编排与制片软件**，实现从 **编剧 → 导演 → 多模态制作 → 多轨非线性合成** 的完整电影制片闭环，原生支持 **Google Flow / Veo 3.1 / Nano Banana / Lyria / Gemini TTS & Chirp 3 HD**，并同时兼容 **Google Cloud Vertex AI**、**Google AI Studio** 与 **OpenAI 兼容网关（DeepSeek / GLM / Qwen-Image）**。

## 核心架构与四阶制片工作流

1. **`01 · 编剧台` ([`ScreenwriterStage.tsx`](./src/components/ScreenwriterStage.tsx))**：
   - 创意/长文输入 → 一句话故事核（Logline）、三幕节拍表（Beat Sheet）、按自然口播语速（~4字/秒）校准的台词定稿。
   - **Google Flow Ingredients 设定集**：提取并生成跨镜头锁型的角色（Character）、场景（Location）、道具（Prop）参考定妆图。
2. **`02 · 导演台` ([`DirectorStage.tsx`](./src/components/DirectorStage.tsx))**：
   - 先确立整片导演视听总构思（色彩剧本 Hex 色板、镜头语言、转场语法、配乐构想与剧本审阅），再拆解为从 `00:00` 严格连续的分镜卡。
   - 每镜独立配置景别、Google Flow 机位运镜（Dolly In/Out、Pan、Tracking、Orbit、Crane、Handheld、Static）、转场及制作通路。
3. **`03 · 制作工坊` ([`ProductionStage.tsx`](./src/components/ProductionStage.tsx))**：
   - **三通路视觉生产**：① **Veo 3.1 原生动态视频**（支持首尾关键帧插值）；② **Nano Banana 关键帧 + FFmpeg 电影级运镜**；③ **24fps 可编程确定性矢量动画 ([`AnimationProgram`](./shared/animationProgram.ts) + `@resvg/resvg-js`)**。
   - **多版本 Take 账本、断点批量制片队列与跨镜连续性核查**。
   - **Google Flow (`flow.google.com`) 协同桥**：一键导出包含 Ingredients 与机位提示词的 `.flowstage.json` Scenebuilder 工程包，并支持回导外部视频片段。
   - **声音工坊**：连续口播合成（Gemini TTS / Chirp 3 HD）+ 自动句子边界 SRT 字幕 + 原创电影配乐（Google Lyria + 内置四情绪立体声合成器）。
4. **`04 · 合成精剪` ([`CompositorStage.tsx`](./src/components/CompositorStage.tsx))**：
   - 五轨非线性时间轴（`V1 画面轨` / `T1 字卡转场轨` / `A1 口播轨` / `A2 配乐轨` / `SRT 字幕`）。
   - **FFmpeg 母版合成器 ([`mediaRenderer.ts`](./server/mediaRenderer.ts))**：SHA-256 增量片段缓存、`xfade` 交叉叠化/黑场转场、Auto-Ducking 人声闪避混音、Noto Sans CJK 字幕烧录与不可变版本账本 `VideoRunManifest`。
5. **`05 · 大模型与 Skill 设置` ([`ModelSettingsPage.tsx`](./src/components/ModelSettingsPage.tsx))**：
   - 继承并升级自 Scentora 的在线模型配置中心：支持 **AES-256-GCM 加密保存线上 API Key 与 Base URL**、一键无损连接测试、10 项制片能力自由接线、五阶创作 `SKILL.md` 导入编辑、Token/成本统计，以及内置 **MCP Server** 在线调试。

## 快速启动

```bash
# 安装依赖
bun install

# 构建前端并启动全栈服务 (默认 http://localhost:8080)
bun run build
bun run start

# 开发模式（前端 Vite 5173 + 后端 Express 8080）
bun run dev:server
bun run dev:client

# 启动独立 Stdio MCP Server（供 Claude Desktop / Gemini CLI / Antigravity 调用）
bun run mcp:stdio
```

## 内置 MCP Tools & Skills

- **HTTP JSON-RPC MCP 端点**：`POST /api/mcp`
- **Stdio MCP 入口**：`mcp/stdio.ts`
- **Project Skills**：位于 `.agents/skills/`（`screenwriter-world-bible`、`google-flow-veo-director`、`character-continuity-supervisor`、`avtool-timeline-compositor`）。
