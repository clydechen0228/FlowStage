---
name: character-continuity-supervisor
description: Audits cross-shot character identity, lighting direction, start/end keyframe anchors, and voiceover-to-duration fit across a FlowStage storyboard.
---

# Character & Visual Continuity Supervisor

Use this skill during Stage 03 Production (`flowstage_continuity_review`, `genmedia_nanobanana_image`, `genmedia_veo_video`).

## Continuity Checklist

1. **Ingredient Reference Conditioning**:
   - Generate reference plates for every `character` and `location` Ingredient first (`genmedia_nanobanana_image`), so per-shot keyframe generation passes those reference images inline to Nano Banana / Gemini Image.
2. **Grounded Physics**:
   - Verify subjects have contact shadows and clear spatial grounding with furniture/floors (preventing floating silhouettes or unmotivated body bobbing).
3. **Invalidation on Edit**:
   - Whenever a shot's `visualScene`, bound `ingredientIds`, or active `Take` changes, reset `continuityStatus` to `pending` and re-verify adjacent cuts before master export.
