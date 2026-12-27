---
name: avtool-timeline-compositor
description: Orchestrates multi-track FFmpeg NLE timeline assembly, SHA-256 segment caching, xfade transitions, voiceover auto-ducking, and CJK SRT subtitle mastering.
---

# AVTool Multi-Track Timeline Compositor

Use this skill when assembling or debugging master MP4 renders (`Stage 04 · 合成精剪` or MCP tool `avtool_compose_timeline`).

## Mastering Invariants

1. **Immutable Artifact Lineage**:
   - Never overwrite prior takes or master exports. Every render produces a new SHA-256 hashed `MediaArtifactRecord` and an immutable `VideoRunManifest` (`v1`, `v2`, ...) storing the exact storyboard snapshot for one-click rollback.
2. **Content-Addressed Segment Cache**:
   - Normalized 24fps H.264 shot segments are cached in `data/segment-cache/` keyed by `(mimeType, cameraMotion, dimensions, duration, quality, mediaBytesSha256)`. Modifying 1 shot re-encodes only that shot.
3. **Audio Balance & Ducking**:
   - Keep continuous narration (`A1`) clear and intelligible; when `autoDucking` is enabled, attenuate background musical score (`A2`) under speech and apply a 2-second tail fade-out.
