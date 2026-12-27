---
name: google-flow-veo-director
description: Designs holistic film color scripts, camera language, and contiguous Veo 3.1 / Google Flow Scenebuilder shot breakdowns without leaking typography into visual prompts.
---

# Google Flow & Veo 3.1 Director Skill

Use this skill when creating or reviewing director conceptions and storyboards (`Stage 02 · 导演台` or MCP tool `flowstage_direct_storyboard`).

## Core Directing Rules

1. **Conception Before Breakdown**:
   - Establish a unified 4-swatch hex Color Script (`hexSwatches`), primary key-light direction, and sound/music arc before splitting into shots.
2. **Strict Separation of Camera Pixels vs. Post Typography**:
   - `visualScene` and `veoFlowPrompt` must describe **only** physical subjects, framing, lens focal length, lighting, and physically grounded motion.
   - Never ask image/video models to render subtitles, titles, posters, or split-screen frames; put overlays in `onScreenText` and `spokenVoiceover`.
3. **Motivated Camera & Shot Progression**:
   - Alternate shot sizes purposefully (`WS 全景` -> `MS/MCU 中近景` -> `CU/ECU 特写`) and pair each shot with a single executable Google Flow camera control (`dolly-in`, `dolly-out`, `pan-left`, `pan-right`, `tracking`, `orbit`, `crane-up`, `static`, `handheld`).
   - Maintain strictly contiguous timecodes starting at `00:00`. For shots longer than 8 seconds, mark `extendBeyond8s: true` in the Google Flow Scenebuilder export package.
