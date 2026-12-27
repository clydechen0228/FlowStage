import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function resolveStaticBin(pkg: 'ffmpeg-static' | 'ffprobe-static', fallback: string): string {
  try {
    const mod = require(pkg);
    const binPath = typeof mod === 'string' ? mod : mod?.path;
    if (typeof binPath === 'string' && existsSync(binPath)) {
      return binPath;
    }
  } catch {
    // Fall back to system PATH binary
  }
  return fallback;
}

export const FFMPEG_BIN = resolveStaticBin('ffmpeg-static', 'ffmpeg');
export const FFPROBE_BIN = resolveStaticBin('ffprobe-static', 'ffprobe');
