# FlowStage Agent Guidelines

- Keep `shared/` free of Node-only or DOM-only imports so contracts are shared cleanly across `src/`, `server/`, and `mcp/`.
- Never return plaintext API keys from `server/modelService.ts` or `/api/model-config`; online secrets must remain encrypted at rest with AES-256-GCM in `model_provider_secrets` and masked (`****abcd`) in responses.
- Never overwrite historical media bytes or rendered master MP4s; every generation creates an immutable SHA-256 verified row in `media_artifacts` and master exports append a `VideoRunManifest`.
- Separate camera-visible descriptions (`visualScene`, `veoFlowPrompt`) from typography overlays (`onScreenText`, `srtSubtitles`).
