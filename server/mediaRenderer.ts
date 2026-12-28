import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { SEGMENT_CACHE_DIR } from './db';
import { FFMPEG_BIN, FFPROBE_BIN, FFMPEG_SUPPORTS_XFADE } from './ffmpegBin';
import {
  programDimensions,
  renderProgramFrameToSvg,
  type AnimationProgram,
} from '../shared/animationProgram';
import type {
  AspectRatio,
  CameraMotionId,
  ComicEffectId,
  MusicMoodId,
  ShotTransition,
  StoryboardShot,
} from '../shared/studioTypes';

const execFileAsync = promisify(execFile);

const BUNDLED_CJK_FONT = path.resolve(process.cwd(), 'assets/fonts/wqy-zenhei.ttc');
const FONT_CANDIDATES = [
  BUNDLED_CJK_FONT,
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
];
const AVAILABLE_FONTS = FONT_CANDIDATES.filter((p) => existsSync(p));

export function dimensionsForAspect(aspect: AspectRatio): { width: number; height: number } {
  return aspect === '16:9' ? { width: 1440, height: 810 } : { width: 720, height: 1280 };
}

export function renderSvgToPngBuffer(svg: string, width?: number): Buffer {
  const resvg = new Resvg(svg, {
    ...(width ? { fitTo: { mode: 'width', value: width } } : {}),
    font: {
      fontFiles: AVAILABLE_FONTS,
      loadSystemFonts: AVAILABLE_FONTS.length === 0,
      defaultFontFamily: existsSync(BUNDLED_CJK_FONT) ? 'WenQuanYi Zen Hei' : 'Noto Sans CJK SC',
    },
  });
  return resvg.render().asPng();
}

const escapeXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines = 3): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const chars = Array.from(clean);
  const lines: string[] = [];
  for (let i = 0; i < chars.length && lines.length < maxLines; i += maxCharsPerLine) {
    let slice = chars.slice(i, i + maxCharsPerLine).join('');
    if (lines.length === maxLines - 1 && i + maxCharsPerLine < chars.length) {
      slice = slice.slice(0, Math.max(1, slice.length - 1)) + '…';
    }
    lines.push(slice);
  }
  return lines;
}

/**
 * Generates an atmospheric cinematic concept keyframe / Flow Ingredient plate via deterministic SVG + Resvg PNG.
 * Used when no live image provider key is configured yet so every stage produces tangible visual frames.
 */
export function renderStudioConceptPlatePng(opts: {
  aspect: AspectRatio;
  kind: 'character' | 'location' | 'prop' | 'style' | 'keyframe';
  title: string;
  subtitle: string;
  paletteHex?: string[];
  seedIndex?: number;
  comicStyle?: boolean;
}): Buffer {
  const { width, height } = dimensionsForAspect(opts.aspect);
  const swatches =
    opts.paletteHex && opts.paletteHex.length >= 3
      ? opts.paletteHex
      : opts.comicStyle
        ? ['#0f1117', '#d9483b', '#f0a538', '#f5ebd6']
        : ['#0d131a', '#d98a3c', '#58b79c', '#f3ead8'];
  const bg = swatches[0] || '#0d131a';
  const primary = swatches[1] || '#d98a3c';
  const secondary = swatches[2] || '#58b79c';
  const light = swatches[3] || '#f3ead8';
  const seed = (opts.seedIndex ?? 1) + 1;
  const cx = Math.round(width * (0.42 + ((seed * 13) % 18) / 100));
  const cy = Math.round(height * 0.44);
  const horizonY = Math.round(height * 0.66);

  const lines = wrapTextLines(opts.subtitle, opts.aspect === '16:9' ? 36 : 20, 2);

  let focalArt = '';
  if (opts.comicStyle) {
    // Rich Song-Dynasty / Guoman ink-wash & dramatic comic panel silhouette art
    const moonX = Math.round(width * (0.2 + ((seed * 19) % 58) / 100));
    const moonY = Math.round(height * 0.24);
    const roofX = Math.round(width * 0.14);
    const roofY = Math.round(height * 0.56);
    const sparks = Array.from({ length: 16 }, (_, i) => {
      const sx = (i * 113 + seed * 53) % width;
      const sy = Math.round(height * 0.18) + ((i * 71 + seed * 37) % Math.round(height * 0.55));
      const r = 1.5 + (i % 4);
      return `<circle cx="${sx}" cy="${sy}" r="${r}" fill="${i % 2 === 0 ? secondary : primary}" fill-opacity="0.72"/>`;
    }).join('');
    focalArt = `
      <!-- Ink-wash Song Dynasty mountains & glowing blood/amber moon -->
      <circle cx="${moonX}" cy="${moonY}" r="${Math.round(Math.min(width, height) * 0.14)}" fill="${primary}" fill-opacity="0.28"/>
      <circle cx="${moonX}" cy="${moonY}" r="${Math.round(Math.min(width, height) * 0.085)}" fill="${light}" fill-opacity="0.82"/>
      <path d="M 0 ${horizonY + 40} Q ${Math.round(width * 0.22)} ${horizonY - 120} ${Math.round(width * 0.48)} ${horizonY - 20} T ${width} ${horizonY - 70} L ${width} ${height} L 0 ${height} Z" fill="#13161f" fill-opacity="0.88"/>
      <path d="M 0 ${horizonY + 70} Q ${Math.round(width * 0.35)} ${horizonY - 50} ${Math.round(width * 0.72)} ${horizonY + 10} T ${width} ${horizonY - 10} L ${width} ${height} L 0 ${height} Z" fill="#0b0d13" fill-opacity="0.95"/>
      <!-- Curved Song Dynasty pagoda eaves silhouette -->
      <path d="M ${roofX - 60} ${roofY} Q ${roofX + 60} ${roofY - 38} ${roofX + 190} ${roofY - 58} Q ${roofX + 310} ${roofY - 34} ${roofX + 410} ${roofY} L ${roofX + 360} ${roofY + 24} L ${roofX} ${roofY + 24} Z" fill="#090b10" stroke="${secondary}" stroke-opacity="0.45" stroke-width="2"/>
      <rect x="${roofX + 42}" y="${roofY + 24}" width="270" height="160" fill="#0c0e14" stroke="${primary}" stroke-opacity="0.25" stroke-width="1.5"/>
      <!-- Glowing Song lantern -->
      <circle cx="${roofX + 178}" cy="${roofY + 58}" r="16" fill="${primary}" fill-opacity="0.9"/>
      <circle cx="${roofX + 178}" cy="${roofY + 58}" r="54" fill="${primary}" fill-opacity="0.22"/>
      <!-- Hero / Warrior dramatic rim-lit silhouette -->
      <path d="M ${cx - 88} ${height} L ${cx - 56} ${cy + 26} Q ${cx} ${cy - 4} ${cx + 58} ${cy + 28} L ${cx + 96} ${height} Z" fill="#0d1118" stroke="${secondary}" stroke-width="2.4" stroke-opacity="0.82"/>
      <circle cx="${cx}" cy="${cy - 18}" r="42" fill="#10151e" stroke="${light}" stroke-width="2" stroke-opacity="0.78"/>
      <!-- Tactical beam / spear slash accent -->
      <polygon points="${cx + 26},${cy + 20} ${width},${cy - 95} ${width},${cy + 85}" fill="${light}" fill-opacity="0.11"/>
      ${sparks}
    `;
  } else if (opts.kind === 'character') {
    // Cinematic rim-lit portrait silhouette & key light halo
    focalArt = `
      <circle cx="${cx}" cy="${cy - 36}" r="${Math.round(Math.min(width, height) * 0.24)}" fill="url(#rimGlow)" opacity="0.85"/>
      <path d="M ${cx - 115} ${horizonY + 80} C ${cx - 105} ${cy + 35}, ${cx + 105} ${cy + 35}, ${cx + 115} ${horizonY + 80} Z" fill="#141b24" stroke="${primary}" stroke-width="2.5" stroke-opacity="0.72"/>
      <circle cx="${cx}" cy="${cy - 22}" r="54" fill="#18212c" stroke="${primary}" stroke-width="2.5" stroke-opacity="0.85"/>
      <path d="M ${cx - 38} ${cy - 34} Q ${cx} ${cy - 78} ${cx + 42} ${cy - 26}" fill="none" stroke="${light}" stroke-width="2" stroke-opacity="0.45"/>
    `;
  } else if (opts.kind === 'prop') {
    focalArt = `
      <circle cx="${cx}" cy="${cy}" r="145" fill="url(#rimGlow)" opacity="0.75"/>
      <rect x="${cx - 56}" y="${cy - 75}" width="112" height="154" rx="22" fill="#17222d" stroke="${primary}" stroke-width="2.5"/>
      <rect x="${cx - 24}" y="${cy - 108}" width="48" height="33" rx="8" fill="${primary}" fill-opacity="0.7"/>
      <circle cx="${cx}" cy="${cy}" r="30" fill="${secondary}" fill-opacity="0.35" stroke="${light}" stroke-opacity="0.6" stroke-width="1.6"/>
    `;
  } else {
    // Architectural cinematic room / window / rain & depth planes
    const winW = Math.round(width * 0.44);
    const winH = Math.round(height * 0.44);
    const winX = Math.round((width - winW) / 2);
    const winY = Math.round(height * 0.16);
    const rainLines = Array.from({ length: 18 }, (_, i) => {
      const rx = winX + 24 + ((i * 97 + seed * 41) % Math.max(40, winW - 48));
      const ry = winY + 18 + ((i * 63 + seed * 29) % Math.max(40, winH - 70));
      return `<line x1="${rx}" y1="${ry}" x2="${rx - 10}" y2="${ry + 42}" stroke="${light}" stroke-opacity="0.22" stroke-width="1.4" stroke-linecap="round"/>`;
    }).join('');
    focalArt = `
      <rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="12" fill="url(#windowSky)" stroke="${primary}" stroke-opacity="0.45" stroke-width="2"/>
      <line x1="${winX + winW / 2}" y1="${winY}" x2="${winX + winW / 2}" y2="${winY + winH}" stroke="${bg}" stroke-width="8"/>
      <line x1="${winX}" y1="${winY + winH * 0.54}" x2="${winX + winW}" y2="${winY + winH * 0.54}" stroke="${bg}" stroke-width="8"/>
      ${rainLines}
      <ellipse cx="${cx}" cy="${horizonY + 18}" rx="${Math.round(width * 0.34)}" ry="38" fill="${primary}" fill-opacity="0.16"/>
      <circle cx="${winX + winW - 64}" cy="${horizonY - 26}" r="18" fill="${primary}" fill-opacity="0.88"/>
      <circle cx="${winX + winW - 64}" cy="${horizonY - 26}" r="48" fill="${primary}" fill-opacity="0.2"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="stageBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="60%" stop-color="#131c26"/>
        <stop offset="100%" stop-color="#090d12"/>
      </linearGradient>
      <linearGradient id="windowSky" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#1a2a3a"/>
        <stop offset="100%" stop-color="#27394a"/>
      </linearGradient>
      <radialGradient id="rimGlow" cx="50%" cy="45%" r="55%">
        <stop offset="0%" stop-color="${primary}" stop-opacity="0.48"/>
        <stop offset="55%" stop-color="${secondary}" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#stageBg)"/>
    <circle cx="${Math.round(width * 0.78)}" cy="${Math.round(height * 0.22)}" r="${Math.round(width * 0.32)}" fill="url(#rimGlow)"/>
    <line x1="0" y1="${horizonY}" x2="${width}" y2="${horizonY}" stroke="${light}" stroke-opacity="0.1" stroke-width="1.5"/>
    ${focalArt}
    <rect x="48" y="${height - 178}" width="${width - 96}" height="126" rx="16" fill="#0b0f15" fill-opacity="0.72" stroke="${primary}" stroke-opacity="0.28" stroke-width="1.2"/>
    <text x="76" y="${height - 134}" fill="${primary}" font-family="WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif" font-size="20" font-weight="700" letter-spacing="2">${escapeXml(opts.title.slice(0, 36))}</text>
    ${lines
      .map(
        (line, idx) =>
          `<text x="76" y="${height - 96 + idx * 30}" fill="${light}" fill-opacity="0.86" font-family="WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif" font-size="21">${escapeXml(line)}</text>`,
      )
      .join('')}
  </svg>`;

  return renderSvgToPngBuffer(svg, width);
}

/**
 * Generates a transparent RGBA 2.5D Comic FX overlay (speed lines, Song scroll title, rain, embers, ink flash, impact SFX)
 * composited on top of moving camera shots in FFmpeg.
 */
export function renderComicOverlayPng(opts: {
  aspect: AspectRatio;
  effect: ComicEffectId;
  overlayText?: string;
}): Buffer {
  const { width, height } = dimensionsForAspect(opts.aspect);
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  const text = (opts.overlayText || '').trim().slice(0, 26);

  let fxLayer = '';

  if (opts.effect === 'zoom_punch' || opts.effect === 'screen_shake') {
    const rays = Array.from({ length: 36 }, (_, i) => {
      const ang = (i / 36) * Math.PI * 2;
      const rInner = Math.round(Math.min(width, height) * (opts.effect === 'screen_shake' ? 0.34 : 0.42));
      const rOuter = Math.round(Math.max(width, height) * 0.78);
      const x1 = Math.round(cx + Math.cos(ang) * rInner);
      const y1 = Math.round(cy + Math.sin(ang) * rInner);
      const x2 = Math.round(cx + Math.cos(ang) * rOuter);
      const y2 = Math.round(cy + Math.sin(ang) * rOuter);
      const col = opts.effect === 'screen_shake' ? (i % 3 === 0 ? '#f59e0b' : '#ffffff') : '#ffffff';
      const sw = i % 2 === 0 ? 3.2 : 1.6;
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-opacity="0.48" stroke-width="${sw}"/>`;
    }).join('');
    fxLayer = `${rays}<rect x="14" y="14" width="${width - 28}" height="${height - 28}" fill="none" stroke="${opts.effect === 'screen_shake' ? '#ef4444' : '#f59e0b'}" stroke-opacity="0.55" stroke-width="6"/>`;
  } else if (opts.effect === 'speed_lines') {
    const streaks = Array.from({ length: 28 }, (_, i) => {
      const y = Math.round((i / 28) * height);
      const len = 180 + ((i * 83) % 340);
      const leftSide = i % 2 === 0;
      const x1 = leftSide ? 0 : width - len;
      const x2 = leftSide ? len : width;
      return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y - 18}" stroke="#f8fafc" stroke-opacity="0.42" stroke-width="${i % 3 === 0 ? 3.5 : 1.5}"/>`;
    }).join('');
    fxLayer = streaks;
  } else if (opts.effect === 'rain_noir') {
    const drops = Array.from({ length: 54 }, (_, i) => {
      const x = (i * 97) % width;
      const y = (i * 61) % height;
      const len = 46 + (i % 4) * 18;
      return `<line x1="${x}" y1="${y}" x2="${x - 16}" y2="${y + len}" stroke="#dbeafe" stroke-opacity="0.34" stroke-width="1.4" stroke-linecap="round"/>`;
    }).join('');
    fxLayer = `${drops}<rect width="${width}" height="${height}" fill="url(#noirVignette)"/>`;
  } else if (opts.effect === 'ember_sparks') {
    const embers = Array.from({ length: 40 }, (_, i) => {
      const x = (i * 109 + 33) % width;
      const y = Math.round(height * 0.25) + ((i * 73) % Math.round(height * 0.72));
      const r = 2 + (i % 5);
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 2 === 0 ? '#f97316' : '#fde047'}" fill-opacity="0.78"/>`;
    }).join('');
    fxLayer = `<rect y="${Math.round(height * 0.68)}" width="${width}" height="${Math.round(height * 0.32)}" fill="url(#emberGlow)"/>${embers}`;
  } else if (opts.effect === 'ink_flash') {
    fxLayer = `
      <path d="M 0 ${Math.round(height * 0.78)} Q ${Math.round(width * 0.45)} ${Math.round(height * 0.42)} ${width} ${Math.round(height * 0.14)}" fill="none" stroke="#09090b" stroke-opacity="0.72" stroke-width="34" stroke-linecap="round"/>
      <path d="M 0 ${Math.round(height * 0.78)} Q ${Math.round(width * 0.45)} ${Math.round(height * 0.42)} ${width} ${Math.round(height * 0.14)}" fill="none" stroke="#fef3c7" stroke-opacity="0.88" stroke-width="6" stroke-linecap="round"/>
    `;
  } else if (opts.effect === 'scroll_title') {
    const boxW = Math.round(width * 0.68);
    const boxX = Math.round((width - boxW) / 2);
    const boxY = Math.round(height * 0.11);
    fxLayer = `
      <rect x="${boxX}" y="${boxY}" width="${boxW}" height="96" rx="8" fill="#14110e" fill-opacity="0.86" stroke="#d4a359" stroke-width="2.5"/>
      <rect x="${boxX + 18}" y="${boxY + 22}" width="52" height="52" rx="4" fill="#b91c1c" stroke="#fca5a5" stroke-width="1.5"/>
      <text x="${boxX + 44}" y="${boxY + 57}" text-anchor="middle" fill="#fef2f2" font-family="WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif" font-size="28" font-weight="800">宋</text>
      <text x="${boxX + 92}" y="${boxY + 60}" fill="#f8ecd4" font-family="WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif" font-size="34" font-weight="800" letter-spacing="4">${escapeXml(text || '铁火入汴梁 · 漫剧')}</text>
    `;
  }

  let calloutLayer = '';
  if (text && opts.effect !== 'scroll_title') {
    const isImpact = opts.effect === 'screen_shake' || opts.effect === 'zoom_punch' || opts.effect === 'ink_flash';
    const fontSize = isImpact ? 52 : 34;
    const ty = isImpact ? Math.round(height * 0.22) : Math.round(height * 0.15);
    const fill = isImpact ? '#fbbf24' : '#f8fafc';
    calloutLayer = `
      <rect x="${Math.round(width * 0.06)}" y="${ty - fontSize - 8}" width="${Math.min(width - 96, text.length * fontSize + 64)}" height="${fontSize + 28}" rx="10" fill="#090b10" fill-opacity="0.72" stroke="${isImpact ? '#ef4444' : '#d97706'}" stroke-width="2.5"/>
      <text x="${Math.round(width * 0.06) + 28}" y="${ty}" fill="${fill}" font-family="WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif" font-size="${fontSize}" font-weight="900" letter-spacing="2">${escapeXml(text)}</text>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <radialGradient id="noirVignette" cx="50%" cy="50%" r="65%">
        <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
        <stop offset="100%" stop-color="#020617" stop-opacity="0.62"/>
      </radialGradient>
      <linearGradient id="emberGlow" x1="0%" y1="100%" x2="0%" y2="0%">
        <stop offset="0%" stop-color="#ea580c" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#ea580c" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${fxLayer}
    ${calloutLayer}
  </svg>`;

  return renderSvgToPngBuffer(svg, width);
}

export async function probeMediaDuration(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync(
    FFPROBE_BIN,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nokey=1:noprint_wrappers=1', filePath],
    { timeout: 20000, maxBuffer: 4096 },
  );
  const val = Number(stdout.trim());
  if (!Number.isFinite(val) || val <= 0) throw new Error('MEDIA_DURATION_INVALID');
  return Math.round(val * 100) / 100;
}

export async function renderAnimationProgramToMp4(
  program: AnimationProgram,
  durationSec: number,
  fps = 24,
): Promise<Buffer> {
  const totalFrames = Math.max(24, Math.min(24 * 30, Math.round(durationSec * fps)));
  const dims = programDimensions(program);
  const workDir = await mkdtemp(path.join(os.tmpdir(), 'flowstage-svg-anim-'));
  const outPath = path.join(workDir, 'motion.mp4');

  try {
    await new Promise<void>((resolve, reject) => {
      const ff = spawn(FFMPEG_BIN, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'image2pipe',
        '-vcodec',
        'png',
        '-framerate',
        String(fps),
        '-i',
        '-',
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-y',
        outPath,
      ]);

      let stderr = '';
      ff.stderr.on('data', (d) => {
        stderr += d.toString();
      });
      ff.on('error', reject);
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFMPEG_SVG_PIPE_FAILED:${code}:${stderr.slice(0, 300)}`));
      });

      (async () => {
        try {
          for (let frame = 0; frame < totalFrames; frame++) {
            const svg = renderProgramFrameToSvg(program, durationSec, frame, fps);
            const png = renderSvgToPngBuffer(svg, dims.width);
            const canContinue = ff.stdin.write(png);
            if (!canContinue) {
              await new Promise<void>((r) => ff.stdin.once('drain', r));
            }
          }
          ff.stdin.end();
        } catch (err) {
          ff.kill('SIGKILL');
          reject(err);
        }
      })();
    });

    return await readFile(outPath);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export function buildImageCameraFilter(
  motion: CameraMotionId,
  durationSec: number,
  dimensions: { width: number; height: number },
  comicEffect?: ComicEffectId,
): string {
  const { width, height } = dimensions;
  const totalFrames = Math.max(24, Math.round(durationSec * 24));
  const frames = Math.max(2, totalFrames - 1);
  const p = `min(on/${frames},1)`;
  const base = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`;

  if (motion === 'static' && (!comicEffect || comicEffect === 'none' || comicEffect === 'scroll_title' || comicEffect === 'rain_noir')) {
    return `${base},fps=24,trim=duration=${durationSec},setpts=PTS-STARTPTS`;
  }

  let z = `1+0.09*${p}`;
  let x = '(iw-iw/zoom)/2';
  let y = '(ih-ih/zoom)/2';

  if (comicEffect === 'screen_shake') {
    z = '1.12';
    x = `(iw-iw/zoom)*(0.5+0.30*sin(on*1.9))`;
    y = `(ih-ih/zoom)*(0.5+0.28*cos(on*2.3))`;
  } else if (comicEffect === 'zoom_punch') {
    z = `1.0+0.20*min(on/16,1)+0.04*${p}`;
    x = '(iw-iw/zoom)/2';
    y = '(ih-ih/zoom)/2';
  } else if (comicEffect === 'speed_lines') {
    z = '1.14';
    x = `(iw-iw/zoom)*${p}`;
    y = '(ih-ih/zoom)/2';
  } else {
    switch (motion) {
      case 'dolly-out':
        z = `1.10-0.09*${p}`;
        break;
      case 'pan-left':
        z = '1.10';
        x = `(iw-iw/zoom)*(1-${p})`;
        break;
      case 'pan-right':
      case 'tracking':
        z = '1.10';
        x = `(iw-iw/zoom)*${p}`;
        break;
      case 'crane-up':
        z = `1.08+0.04*${p}`;
        y = `(ih-ih/zoom)*(1-${p})`;
        break;
      case 'orbit':
        z = `1.06+0.06*${p}`;
        x = `(iw-iw/zoom)*(0.5+0.35*sin(${p}*3.14159))`;
        break;
      case 'handheld':
        z = `1.06+0.02*sin(on/8)`;
        x = `(iw-iw/zoom)*(0.5+0.12*sin(on/11))`;
        y = `(ih-ih/zoom)*(0.5+0.10*cos(on/9))`;
        break;
      case 'dolly-in':
      default:
        z = `1+0.10*${p}`;
        break;
    }
  }

  return `${base},zoompan=z='${z}':x='${x}':y='${y}':d=${totalFrames}:s=${width}x${height}:fps=24,trim=duration=${durationSec},setpts=PTS-STARTPTS`;
}

export async function renderStillKeyframeToMp4(input: {
  imageBytes: Buffer;
  mimeType: string;
  cameraMotion: CameraMotionId;
  durationSec: number;
  aspectRatio: AspectRatio;
  comicEffect?: ComicEffectId;
  comicOverlayText?: string;
}): Promise<Buffer> {
  const dims = dimensionsForAspect(input.aspectRatio);
  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-keyframe-'));
  try {
    const ext = input.mimeType === 'image/jpeg' ? 'jpg' : 'png';
    const src = path.join(work, `still.${ext}`);
    const out = path.join(work, 'shot.mp4');
    await writeFile(src, input.imageBytes);
    const effect = input.comicEffect || 'none';
    const hasOverlay = effect !== 'none' || Boolean(input.comicOverlayText?.trim());
    const vf = buildImageCameraFilter(input.cameraMotion, input.durationSec, dims, effect);
    const isStatic =
      input.cameraMotion === 'static' &&
      (effect === 'none' || effect === 'scroll_title' || effect === 'rain_noir');

    const args: string[] = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    if (isStatic) args.push('-loop', '1', '-framerate', '24');
    args.push('-i', src);

    if (hasOverlay) {
      const overlayPath = path.join(work, 'comic-fx.png');
      const overlayPng = renderComicOverlayPng({
        aspect: input.aspectRatio,
        effect,
        overlayText: input.comicOverlayText,
      });
      await writeFile(overlayPath, overlayPng);
      args.push('-i', overlayPath);
      args.push(
        '-filter_complex',
        `[0:v]${vf}[bg];[bg][1:v]overlay=0:0:shortest=1[out]`,
        '-map',
        '[out]',
      );
    } else {
      args.push('-vf', vf);
    }

    args.push(
      '-an',
      '-r',
      '24',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-t',
      String(input.durationSec),
      '-movflags',
      '+faststart',
      '-y',
      out,
    );

    await execFileAsync(FFMPEG_BIN, args, { timeout: 120000, maxBuffer: 8192 });
    return await readFile(out);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Synthesizes an original deterministic stereo musical score in 4 distinct cinematic moods.
 * Evolved from Scentora's server/cinematicScore.ts & originalAmbientWav.
 */
export async function synthesizeProceduralScoreMp3(mood: MusicMoodId, durationSec: number): Promise<Buffer> {
  const safeSec = Math.max(4, Math.min(240, Math.round(durationSec)));
  const rate = 22050;
  const totalSamples = Math.ceil(safeSec * rate);
  const wav = Buffer.alloc(44 + totalSamples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + totalSamples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(totalSamples * 2, 40);

  const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / rate;
    const fade = Math.min(1, t / 1.5, (safeSec - t) / 2.0);
    let sample = 0;

    if (mood === 'ambient432') {
      sample =
        Math.sin(2 * Math.PI * 216 * t) * 0.42 +
        Math.sin(2 * Math.PI * 269.7 * t) * 0.24 +
        Math.sin(2 * Math.PI * 323.6 * t) * 0.18 +
        Math.sin(2 * Math.PI * 432 * t) * (0.14 + 0.04 * Math.sin(t * 0.4));
    } else if (mood === 'nocturne') {
      const chords = [
        [48, 55, 60, 63],
        [44, 51, 56, 60],
        [46, 53, 58, 62],
        [43, 50, 55, 59],
      ];
      const arp = [72, 75, 79, 77, 75, 72, 70, 67];
      const bar = Math.floor(t / 4);
      const chord = chords[bar % 4];
      for (const note of chord) {
        const hz = midi(note);
        sample += 0.055 * (Math.sin(2 * Math.PI * hz * t) + 0.25 * Math.sin(2 * Math.PI * hz * 2 * t));
      }
      const step = t % 0.75;
      const mHz = midi(arp[(Math.floor(t / 0.75) + bar) % arp.length]);
      sample += 0.14 * Math.exp(-step * 3.2) * (Math.sin(2 * Math.PI * mHz * step) + 0.3 * Math.sin(4 * Math.PI * mHz * step));
    } else if (mood === 'pulse') {
      const bassNotes = [38, 38, 41, 43];
      const bar = Math.floor(t / 2);
      const hz = midi(bassNotes[bar % 4]);
      const beat = t % 0.5;
      const sub = Math.sin(2 * Math.PI * hz * t) * 0.26;
      const kick = 0.22 * Math.exp(-beat * 14) * Math.sin(2 * Math.PI * (52 * beat + 4 * (1 - Math.exp(-beat * 14))));
      const pad = 0.07 * Math.sin(2 * Math.PI * midi(62) * t) + 0.06 * Math.sin(2 * Math.PI * midi(69) * t);
      sample = sub + kick + pad;
    } else {
      // Cinematic strings & warm piano pulse (120 BPM)
      const chords = [
        [45, 52, 57, 60],
        [41, 48, 53, 57],
        [48, 55, 60, 64],
        [43, 50, 55, 59],
      ];
      const melody = [69, 72, 76, 74, 72, 69, 67, 64];
      const chapter = Math.floor(t / 6);
      const chord = chords[chapter % 4];
      for (const note of chord) {
        const hz = midi(note);
        sample += 0.048 * (Math.sin(2 * Math.PI * hz * t) + 0.22 * Math.sin(2 * Math.PI * hz * 2.002 * t));
      }
      const nt = t % 1;
      const mt = midi(melody[(Math.floor(t) + chapter) % 8]);
      sample += 0.11 * Math.exp(-nt * 3.8) * (Math.sin(2 * Math.PI * mt * nt) + 0.32 * Math.sin(2 * Math.PI * mt * 2.01 * nt));
      const bar = t % 2;
      sample += 0.09 * Math.exp(-bar * 10) * Math.sin(2 * Math.PI * (48 * bar + 5 * (1 - Math.exp(-bar * 10))));
    }

    const clamped = Math.round(Math.tanh(sample * 1.8) * 0.72 * Math.max(0, fade) * 32767);
    wav.writeInt16LE(Math.max(-32767, Math.min(32767, clamped)), 44 + i * 2);
  }

  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-score-'));
  try {
    const wavPath = path.join(work, 'score.wav');
    const mp3Path = path.join(work, 'score.mp3');
    await writeFile(wavPath, wav);
    await execFileAsync(
      FFMPEG_BIN,
      ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', wavPath, '-ac', '2', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '160k', '-y', mp3Path],
      { timeout: 30000 },
    );
    return await readFile(mp3Path);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export function wrapSubtitleLine(text: string, maxChars = 20): string {
  const cleaned = (text || '').replace(/\r/g, '').trim();
  if (!cleaned) return '';
  const resultLines: string[] = [];
  for (const rawLine of cleaned.split('\n')) {
    const chars = Array.from(rawLine.trim());
    if (chars.length <= maxChars) {
      if (chars.length) resultLines.push(chars.join(''));
      continue;
    }
    let rest = chars.join('');
    while (Array.from(rest).length > maxChars) {
      const arr = Array.from(rest);
      const target = Math.min(maxChars, Math.ceil(arr.length / Math.ceil(arr.length / maxChars)));
      let splitAt = -1;
      for (let i = Math.min(maxChars, arr.length - 1); i >= Math.max(8, target - 5); i--) {
        if (/[，,、；;：:。！？!? ]/.test(arr[i])) {
          splitAt = i + 1;
          break;
        }
      }
      if (splitAt <= 0) splitAt = target;
      resultLines.push(arr.slice(0, splitAt).join('').trim());
      rest = arr.slice(splitAt).join('').trim();
    }
    if (rest) resultLines.push(rest);
  }
  return resultLines.join('\n');
}

export function wrapSrtForBurnIn(srtText: string, aspectRatio: AspectRatio): string {
  const maxChars = aspectRatio === '9:16' ? 13 : 20;
  const blocks = (srtText || '').replace(/\r/g, '').trim().split(/\n{2,}/);
  return (
    blocks
      .map((block) => {
        const lines = block.split('\n');
        if (lines.length < 3) return block;
        const header = lines.slice(0, 2);
        const body = wrapSubtitleLine(lines.slice(2).join('\n'), maxChars);
        return [...header, body].join('\n');
      })
      .join('\n\n') + '\n'
  );
}

export function buildSrtFromSentences(script: string, totalSeconds: number): string {
  const sentences =
    script
      .match(/[^。！？.!?\n]+[。！？.!?]+[”’」』"'》】）)]*|[^。！？.!?\n]+/gu)
      ?.map((s) => s.trim())
      .filter((s) => s.replace(/[”’」』"'》】）)\s]/g, '').length > 0) || [script.trim() || '…'];
  const totalWeight = Math.max(1, sentences.reduce((sum, s) => sum + Array.from(s).length, 0));
  let cursor = 0;
  const stamp = (sec: number) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = String(Math.floor(ms / 3_600_000)).padStart(2, '0');
    const m = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0');
    const s = String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0');
    const rem = String(ms % 1000).padStart(3, '0');
    return `${h}:${m}:${s},${rem}`;
  };

  return sentences
    .map((line, i) => {
      const start = cursor;
      cursor = i === sentences.length - 1 ? totalSeconds : cursor + (totalSeconds * Array.from(line).length) / totalWeight;
      return `${i + 1}\n${stamp(start)} --> ${stamp(Math.max(start + 0.4, cursor))}\n${line}\n`;
    })
    .join('\n');
}

export function buildSrtFromStoryboardShots(shots: StoryboardShot[]): string {
  const stamp = (sec: number) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = String(Math.floor(ms / 3_600_000)).padStart(2, '0');
    const m = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0');
    const s = String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0');
    const rem = String(ms % 1000).padStart(3, '0');
    return `${h}:${m}:${s},${rem}`;
  };
  let pos = 0;
  const blocks: string[] = [];
  let idx = 1;
  for (const shot of shots) {
    const line = (shot.spokenVoiceover || shot.onScreenText || '').trim();
    const end = pos + shot.durationSec;
    if (line) {
      blocks.push(`${idx++}\n${stamp(pos + 0.15)} --> ${stamp(Math.max(pos + 0.5, end - 0.15))}\n${line}\n`);
    }
    pos = end;
  }
  return blocks.join('\n');
}

/**
 * Generates a subtle warm studio timing-guide narration track when external TTS API key is not configured yet,
 * so multi-track mixing, ducking, and SRT timing alignment can still be previewed and exported cleanly.
 */
export async function synthesizeGuideNarrationMp3(shots: StoryboardShot[]): Promise<{
  bytes: Buffer;
  durationSec: number;
  srt: string;
}> {
  const totalSec = Math.max(3, shots.reduce((acc, s) => acc + s.durationSec, 0));
  const rate = 22050;
  const samples = Math.ceil(totalSec * rate);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);

  // Soft cue chime at the start of each spoken shot + quiet breath room
  let cursor = 0;
  const cues = shots.map((s) => {
    const start = cursor;
    cursor += s.durationSec;
    return { start, end: cursor, hasSpeech: Boolean(s.spokenVoiceover?.trim()) };
  });

  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    let val = 0;
    for (const cue of cues) {
      if (cue.hasSpeech && t >= cue.start && t < cue.start + 0.45) {
        const dt = t - cue.start;
        val += 0.14 * Math.exp(-dt * 9) * (Math.sin(2 * Math.PI * 528 * dt) + 0.4 * Math.sin(2 * Math.PI * 792 * dt));
      }
    }
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, val)) * 32767), 44 + i * 2);
  }

  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-guide-tts-'));
  try {
    const wavPath = path.join(work, 'guide.wav');
    const mp3Path = path.join(work, 'guide.mp3');
    await writeFile(wavPath, wav);
    await execFileAsync(
      FFMPEG_BIN,
      ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', wavPath, '-ac', '2', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k', '-y', mp3Path],
      { timeout: 30000 },
    );
    return {
      bytes: await readFile(mp3Path),
      durationSec: totalSec,
      srt: buildSrtFromStoryboardShots(shots),
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const mapExecutableTransition = (t?: ShotTransition): 'cut' | 'dissolve' | 'fade-black' => {
  if (t === 'fade-black') return 'fade-black';
  if (t === 'dissolve' || t === 'j-cut' || t === 'l-cut') return 'dissolve';
  return 'cut';
};

/**
 * Multi-track FFmpeg NLE Master Compositor (extracted & upgraded from Scentora server/videoStoryboardRender.ts):
 * - SHA-256 content-addressed segment cache
 * - Per-shot video or image+camera-motion normalization
 * - xfade transitions (cut / dissolve / dip-to-black)
 * - Dual-track voiceover + music mixing with optional Auto-Ducking
 * - Optional CJK SRT subtitle burn-in
 */
export async function composeMasterTimelineMp4(input: {
  shots: StoryboardShot[];
  materials: Array<{ bytes: Buffer; mimeType: string }>;
  aspectRatio: AspectRatio;
  narrationBytes?: Buffer;
  bgmBytes?: Buffer;
  srtText?: string;
  burnSubtitles: boolean;
  voiceVolume: number;
  bgmVolume: number;
  videoAudioVolume?: number;
  narrationMixMode?: 'video_first' | 'balanced' | 'narration_only';
  autoDucking: boolean;
  highQuality: boolean;
}): Promise<{
  bytes: Buffer;
  durationSec: number;
  plannedDurationSec: number;
  transitionsApplied: number;
  segmentsRendered: number;
  segmentsReused: number;
}> {
  if (!input.shots.length || input.shots.length !== input.materials.length) {
    throw new Error('COMPOSITOR_SHOT_MATERIAL_MISMATCH');
  }
  const dims = dimensionsForAspect(input.aspectRatio);
  const durations = input.shots.map((s) => Math.max(2, Math.min(30, Math.round(s.durationSec || 5))));
  const plannedTotal = durations.reduce((a, b) => a + b, 0);
  const transitions = input.shots.slice(0, -1).map((s) => mapExecutableTransition(s.transition));
  const hasXfade = FFMPEG_SUPPORTS_XFADE && transitions.some((t) => t !== 'cut');

  await mkdir(SEGMENT_CACHE_DIR, { recursive: true });
  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-master-'));

  try {
    const segments: string[] = [];
    let segmentsRendered = 0;
    let segmentsReused = 0;

    for (let i = 0; i < input.shots.length; i++) {
      const shot = input.shots[i];
      const mat = input.materials[i];
      const segDuration = durations[i] + (hasXfade && transitions[i] && transitions[i] !== 'cut' ? 0.5 : 0);
      const isVideo = mat.mimeType === 'video/mp4' || mat.mimeType === 'video/webm';

      const cacheKey = createHash('sha256')
        .update('flowstage-seg-v2-sfx')
        .update(mat.mimeType)
        .update(isVideo ? 'video' : shot.cameraMotion)
        .update(JSON.stringify({ dims, segDuration, hq: input.highQuality }))
        .update(mat.bytes)
        .digest('hex');

      const cacheFile = path.join(SEGMENT_CACHE_DIR, `${cacheKey}.mp4`);
      const segFile = path.join(work, `seg-${i}.mp4`);
      const cachedStat = await stat(cacheFile).catch(() => null);

      if (cachedStat && cachedStat.size > 1024) {
        const d = await probeMediaDuration(cacheFile).catch(() => -1);
        if (Math.abs(d - segDuration) <= 0.2) {
          await copyFile(cacheFile, segFile);
          segmentsReused++;
          segments.push(segFile);
          continue;
        }
      }

      const ext = isVideo ? 'mp4' : mat.mimeType === 'image/jpeg' ? 'jpg' : 'png';
      const srcFile = path.join(work, `src-${i}.${ext}`);
      await writeFile(srcFile, mat.bytes);

      const scalePad = `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease,pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=black`;
      let vf: string;
      let srcHasAudio = false;
      if (isVideo) {
        const srcDur = await probeMediaDuration(srcFile);
        const factor = (segDuration / Math.max(0.5, srcDur)).toFixed(6);
        vf = `${scalePad},setpts=${factor}*(PTS-STARTPTS),fps=24,tpad=stop_mode=clone:stop_duration=${segDuration},trim=duration=${segDuration},setpts=PTS-STARTPTS`;
        const audioProbe = await execFileAsync(
          FFPROBE_BIN,
          ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', srcFile],
          { timeout: 15000, maxBuffer: 2048 },
        ).catch(() => ({ stdout: '' }));
        srcHasAudio = audioProbe.stdout.trim().length > 0;
      } else {
        vf = buildImageCameraFilter(shot.cameraMotion, segDuration, dims);
      }

      const needsLoop = !isVideo && shot.cameraMotion === 'static';
      const segArgs: string[] = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        ...(needsLoop ? ['-loop', '1', '-framerate', '24'] : []),
        '-i',
        srcFile,
      ];
      if (!srcHasAudio) {
        segArgs.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
      }
      segArgs.push(
        '-vf',
        vf,
        '-map',
        '0:v:0',
        '-map',
        srcHasAudio ? '0:a:0' : '1:a:0',
        ...(srcHasAudio ? ['-af', 'aresample=44100,apad'] : []),
        '-r',
        '24',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        input.highQuality ? '19' : '27',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-ar',
        '44100',
        '-ac',
        '2',
        '-b:a',
        '128k',
        '-t',
        String(segDuration),
        '-y',
        segFile,
      );
      await execFileAsync(FFMPEG_BIN, segArgs, { timeout: 180000, maxBuffer: 8192 });

      const tmpCache = path.join(SEGMENT_CACHE_DIR, `${cacheKey}.${randomUUID()}.tmp`);
      try {
        await copyFile(segFile, tmpCache);
        await rename(tmpCache, cacheFile);
      } finally {
        await rm(tmpCache, { force: true });
      }
      segmentsRendered++;
      segments.push(segFile);
    }

    const visualPath = path.join(work, 'visual.mp4');
    if (hasXfade && segments.length > 1) {
      const filters = segments.map((_, idx) => `[${idx}:v]fps=24,settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[v${idx}]`);
      const aInputs = segments.map((_, idx) => `[${idx}:a]`).join('');
      let cur = 'v0';
      let offset = durations[0];
      for (let i = 1; i < segments.length; i++) {
        const next = `x${i}`;
        const tr = transitions[i - 1];
        if (tr === 'cut') {
          filters.push(`[${cur}][v${i}]concat=n=2:v=1:a=0[${next}]`);
        } else {
          filters.push(
            `[${cur}][v${i}]xfade=transition=${tr === 'fade-black' ? 'fadeblack' : 'fade'}:duration=0.5:offset=${offset}[${next}]`,
          );
        }
        cur = next;
        offset += durations[i];
      }
      filters.push(`${aInputs}concat=n=${segments.length}:v=0:a=1[sfx_concat]`);
      await execFileAsync(
        FFMPEG_BIN,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostdin',
          ...segments.flatMap((f) => ['-i', f]),
          '-filter_complex',
          filters.join(';'),
          '-map',
          `[${cur}]`,
          '-map',
          '[sfx_concat]',
          '-r',
          '24',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          input.highQuality ? '19' : '27',
          '-threads',
          '2',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-b:a',
          '128k',
          '-t',
          String(plannedTotal),
          '-y',
          visualPath,
        ],
        { timeout: 240000, maxBuffer: 8192 },
      );
    } else {
      const listFile = path.join(work, 'concat.txt');
      await writeFile(listFile, segments.map((f) => `file '${f}'`).join('\n'));
      await execFileAsync(
        FFMPEG_BIN,
        ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-y', visualPath],
        { timeout: 120000 },
      );
    }

    // Prepare audio inputs
    let voiceFile: string | null = null;
    let bgmFile: string | null = null;
    if (input.narrationBytes?.length) {
      voiceFile = path.join(work, 'voice.mp3');
      await writeFile(voiceFile, input.narrationBytes);
    }
    if (input.bgmBytes?.length) {
      bgmFile = path.join(work, 'bgm.mp3');
      await writeFile(bgmFile, input.bgmBytes);
    }

    let srtFile: string | null = null;
    if (input.burnSubtitles && input.srtText?.trim()) {
      srtFile = path.join(work, 'subs.srt');
      await writeFile(srtFile, wrapSrtForBurnIn(input.srtText, input.aspectRatio));
    }

    const finalPath = path.join(work, 'master.mp4');
    // 3-mode cinema mix: Video Native Dialogue/SFX (0:a) + External Narration (A1) + Lyria BGM (A2)
    const mixMode = input.narrationMixMode || 'balanced';
    const effectiveVoiceFile = mixMode === 'video_first' ? null : voiceFile;
    const sfxVol = mixMode === 'narration_only' ? 0 : Math.max(0, Math.min(1.5, input.videoAudioVolume ?? 1.0));
    const vVol = Math.max(0, Math.min(1.8, input.voiceVolume ?? 1.0)) * (mixMode === 'balanced' && sfxVol > 0 ? 0.72 : 1.0);
    const bVol = Math.max(0.05, Math.min(1.0, input.bgmVolume ?? 0.35));

    let audioFilter = '';
    if (effectiveVoiceFile && bgmFile && sfxVol > 0) {
      // 3 tracks: Video Native Audio + External Narration + BGM (cancel FFmpeg 4.1 amix 1/3 scaling)
      const bgmGain = (input.autoDucking ? bVol * 0.8 : bVol) * 3.0;
      const voGain = vVol * 3.0;
      const sfxGain = sfxVol * 3.0;
      audioFilter = `[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=${sfxGain.toFixed(3)},apad[sfx];[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${voGain.toFixed(3)},apad[vo];[2:a]aresample=44100,aformat=channel_layouts=stereo,volume=${bgmGain.toFixed(3)},afade=t=out:st=${Math.max(0, plannedTotal - 2)}:d=2[bgm];[sfx][vo][bgm]amix=inputs=3:duration=first:dropout_transition=0,alimiter=limit=0.95[aout]`;
    } else if (effectiveVoiceFile && bgmFile) {
      // 2 tracks: Narration Only + BGM (Video native audio muted)
      const bgmGain = (input.autoDucking ? bVol * 0.8 : bVol) * 2.0;
      const voGain = vVol * 2.0;
      audioFilter = `[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${voGain.toFixed(3)},apad[vo];[2:a]aresample=44100,aformat=channel_layouts=stereo,volume=${bgmGain.toFixed(3)},afade=t=out:st=${Math.max(0, plannedTotal - 2)}:d=2[bgm];[vo][bgm]amix=inputs=2:duration=first:dropout_transition=0,alimiter=limit=0.95[aout]`;
    } else if (effectiveVoiceFile && sfxVol > 0) {
      const voGain = vVol * 2.0;
      const sfxGain = sfxVol * 2.0;
      audioFilter = `[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=${sfxGain.toFixed(3)},apad[sfx];[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${voGain.toFixed(3)},apad[vo];[sfx][vo]amix=inputs=2:duration=first:dropout_transition=0,alimiter=limit=0.95[aout]`;
    } else if (effectiveVoiceFile) {
      audioFilter = `[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${vVol.toFixed(3)},apad,alimiter=limit=0.95[aout]`;
    } else if (bgmFile && sfxVol > 0) {
      // Video First mode: Video Native Dialogue/SFX + Lyria BGM (no external narration!)
      const bgmGain = (input.autoDucking ? bVol * 0.82 : bVol) * 2.0;
      const sfxGain = sfxVol * 2.0;
      audioFilter = `[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=${sfxGain.toFixed(3)},apad[sfx];[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${bgmGain.toFixed(3)},afade=t=out:st=${Math.max(0, plannedTotal - 2)}:d=2[bgm];[sfx][bgm]amix=inputs=2:duration=first:dropout_transition=0,alimiter=limit=0.95[aout]`;
    } else if (bgmFile) {
      audioFilter = `[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${bVol.toFixed(3)},afade=t=out:st=${Math.max(0, plannedTotal - 2)}:d=2,alimiter=limit=0.95[aout]`;
    } else {
      audioFilter = `[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=${Math.max(0.1, sfxVol).toFixed(3)}[aout]`;
    }

    const baseArgs = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', visualPath];
    if (effectiveVoiceFile && bgmFile) baseArgs.push('-i', effectiveVoiceFile, '-stream_loop', '-1', '-i', bgmFile);
    else if (effectiveVoiceFile) baseArgs.push('-i', effectiveVoiceFile);
    else if (bgmFile) baseArgs.push('-stream_loop', '-1', '-i', bgmFile);
    baseArgs.push('-map', '0:v:0', '-filter_complex', audioFilter, '-map', '[aout]');

    const tailArgs = ['-c:a', 'aac', '-b:a', '192k', '-t', String(plannedTotal), '-movflags', '+faststart', '-y', finalPath];

    if (srtFile) {
      const escapedSrt = srtFile.replace(/\\/g, '/').replace(/:/g, '\\:');
      const fontsDir = path.resolve(process.cwd(), 'assets/fonts').replace(/\\/g, '/').replace(/:/g, '\\:');
      const subFont = existsSync(BUNDLED_CJK_FONT) ? 'WenQuanYi Zen Hei' : 'Noto Sans CJK SC';
      const withSubs = [
        ...baseArgs,
        '-vf',
        `subtitles='${escapedSrt}':fontsdir='${fontsDir}':force_style='FontName=${subFont},FontSize=15,PrimaryColour=&H00F8FAFC,OutlineColour=&H000D1117,BorderStyle=3,Outline=1.4,Shadow=0,MarginL=36,MarginR=36,MarginV=24,WrapStyle=2'`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        input.highQuality ? '19' : '27',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        ...tailArgs,
      ];
      try {
        await execFileAsync(FFMPEG_BIN, withSubs, { timeout: 300000, maxBuffer: 16384 });
      } catch {
        await execFileAsync(FFMPEG_BIN, [...baseArgs, '-c:v', 'copy', ...tailArgs], { timeout: 300000, maxBuffer: 16384 });
      }
    } else {
      await execFileAsync(FFMPEG_BIN, [...baseArgs, '-c:v', 'copy', ...tailArgs], { timeout: 300000, maxBuffer: 16384 });
    }

    const actualDuration = await probeMediaDuration(finalPath);
    const bytes = await readFile(finalPath);
    if (bytes.length < 1024) throw new Error('MASTER_RENDER_EMPTY');

    return {
      bytes,
      durationSec: actualDuration,
      plannedDurationSec: plannedTotal,
      transitionsApplied: transitions.filter((t) => t !== 'cut').length,
      segmentsRendered,
      segmentsReused,
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Extract the final video frame of an MP4 clip as a PNG buffer so it can anchor the
 * next continuous-scene shot (or Episode N+1 Shot 1) for seamless visual continuity.
 */
export async function extractLastFramePng(mp4Bytes: Buffer): Promise<Buffer | null> {
  const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-lastframe-'));
  try {
    const inPath = path.join(work, 'clip.mp4');
    const outPath = path.join(work, 'last.png');
    await writeFile(inPath, mp4Bytes);
    await execFileAsync(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-sseof',
        '-0.2',
        '-i',
        inPath,
        '-vframes',
        '1',
        '-q:v',
        '2',
        '-y',
        outPath,
      ],
      { timeout: 25000 },
    );
    const png = await readFile(outPath);
    return png.length > 512 ? png : null;
  } catch (err) {
    console.warn('[MediaRenderer] extractLastFramePng failed:', err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

