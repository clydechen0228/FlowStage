import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function resolveBin(candidates: string[], fallback: string): string {
  for (const pkgPath of candidates) {
    try {
      const resolved = require.resolve(pkgPath);
      if (existsSync(resolved)) {
        try {
          chmodSync(resolved, 0o755);
        } catch {
          // Read-only filesystem (e.g. Cloud Run) preserves uploaded execute bits
        }
        return resolved;
      }
    } catch {
      // Try next candidate
    }
  }
  return fallback;
}

export const FFMPEG_BIN = resolveBin(['@ffmpeg-installer/linux-x64/ffmpeg'], 'ffmpeg');
export const FFPROBE_BIN = resolveBin(['@ffprobe-installer/linux-x64/ffprobe'], 'ffprobe');

function detectFilter(filterName: string): boolean {
  try {
    const out = execFileSync(FFMPEG_BIN, ['-hide_banner', '-filters'], { timeout: 5000 }).toString();
    return new RegExp(`\\b${filterName}\\b`).test(out);
  } catch {
    return false;
  }
}

export const FFMPEG_SUPPORTS_XFADE = detectFilter('xfade');
