#!/usr/bin/env node
/**
 * KRONA-DEV-41 — regenerate brand raster package from owner source PNGs.
 *
 * Sources (read-only):
 *   assets/brand/source/logo-tree-master.png  — Celtic tree, gold on dark
 *   assets/brand/source/logo-leaves-clean.png — leaves mark, gold on flat cream (no plate)
 *   assets/brand/source/logo-leaves-master.png — legacy mockup with plate+shadow (kept, unused)
 *
 * Reproducible: same Node + sharp + to-ico + sources → same sha256 outputs
 * (PNG compressionLevel fixed; ICO via to-ico).
 *
 * Usage: node scripts/build-brand-assets.mjs
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import toIco from 'to-ico';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BRAND = join(ROOT, 'assets', 'brand');
const SOURCE = join(BRAND, 'source');

const CREAM = { r: 243, g: 241, b: 235 }; // #F3F1EB
const CREAM_SAMPLE = { r: 250, g: 243, b: 224 }; // measured logo-leaves-clean.png corner
const GRAPHITE = { r: 37, g: 39, b: 34 };
const OG_TITLE = '#F7F0E3';
const OG_SUB = '#D4B16D';

const PNG = { compressionLevel: 9, adaptiveFiltering: true, palette: false };
const SAFE_PAD = 0.07;

async function writePng(path, pipeline) {
  await mkdir(dirname(path), { recursive: true });
  const buf = await pipeline.png(PNG).toBuffer();
  await writeFile(path, buf);
  return buf;
}

async function writeRawPng(path, { data, width, height }) {
  await mkdir(dirname(path), { recursive: true });
  const buf = await sharp(data, { raw: { width, height, channels: 4 } })
    .png(PNG)
    .toBuffer();
  await writeFile(path, buf);
  return buf;
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function dist3(r, g, b, k) {
  return Math.hypot(r - k.r, g - k.g, b - k.b);
}

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** True if pixel looks like gold/bronze mark (not cream plate / taupe shadow). */
function isGoldPixel(r, g, b) {
  const L = luminance(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  const warm = r - b;
  const dCream = Math.min(dist3(r, g, b, CREAM_SAMPLE), dist3(r, g, b, CREAM));

  if (dCream < 30) return false;
  if (L > 200 && chroma < 40) return false;

  // Plate drop-shadow: muted warm taupe
  if (L > 120 && L < 210 && chroma < 70 && warm < 70 && r < 220) {
    if (chroma < 55 + (210 - L) * 0.15) return false;
  }

  // Darkened cream (contact shadow under mark)
  const t = 1 - L / 239;
  if (t > 0.05 && t < 0.7) {
    const sr = CREAM_SAMPLE.r * (1 - t * 0.9);
    const sg = CREAM_SAMPLE.g * (1 - t * 0.9);
    const sb = CREAM_SAMPLE.b * (1 - t * 0.9);
    if (Math.hypot(r - sr, g - sg, b - sb) < 22 && chroma < 50) return false;
  }

  const goldLike =
    warm > 30 &&
    chroma > 28 &&
    r >= g - 5 &&
    g >= b - 8 &&
    (chroma > 45 || warm > 45 || L < 110);
  const darkBronze =
    warm > 20 && chroma > 15 && L < 100 && L > 12 && r >= g && g >= b - 5;
  return goldLike || darkBronze;
}

/** Soft gold score 0..1 for edge feathering. */
function goldScore(r, g, b) {
  if (isGoldPixel(r, g, b)) return 1;
  const L = luminance(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  const warm = r - b;
  const dCream = Math.min(dist3(r, g, b, CREAM_SAMPLE), dist3(r, g, b, CREAM));
  if (dCream < 20 || (L > 210 && chroma < 35)) return 0;
  const raw =
    Math.max(0, warm - 18) * 0.4 +
    Math.max(0, chroma - 18) * 0.4 +
    (r >= g - 8 ? 8 : 0);
  return Math.max(0, Math.min(1, raw / 50));
}

function dilateMask(mask, w, h, R) {
  const dst = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          if (dx * dx + dy * dy > R * R) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          dst[ny * w + nx] = 1;
        }
      }
    }
  }
  return dst;
}

/**
 * Collect 4-connected components from a binary mask.
 * @returns {{ components: number[][], largestArea: number }}
 */
function findComponents(mask, w, h) {
  const seen = new Uint8Array(w * h);
  const components = [];
  let largestArea = 0;
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || seen[i]) continue;
    const q = [i];
    seen[i] = 1;
    let qi = 0;
    while (qi < q.length) {
      const cur = q[qi++];
      const x = cur % w;
      const y = (cur - x) / w;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (!seen[ni] && mask[ni]) {
          seen[ni] = 1;
          q.push(ni);
        }
      }
    }
    components.push(q);
    if (q.length > largestArea) largestArea = q.length;
  }
  return { components, largestArea };
}

/**
 * Keep ALL components whose area is >= minRatio of the largest
 * (default 5%). Drops only tiny gold-mask noise — not the center leaf.
 */
function keepSignificantComponents(mask, w, h, minRatio = 0.05) {
  const { components, largestArea } = findComponents(mask, w, h);
  const threshold = Math.max(1, Math.floor(largestArea * minRatio));
  const keep = new Uint8Array(w * h);
  let kept = 0;
  const sizes = [];
  for (const q of components) {
    sizes.push(q.length);
    if (q.length < threshold) continue;
    kept += 1;
    for (const i of q) keep[i] = 1;
  }
  sizes.sort((a, b) => b - a);
  return {
    keep,
    stats: {
      total: components.length,
      kept,
      largestArea,
      threshold,
      minRatio,
      sizesTop: sizes.slice(0, 8),
    },
  };
}

/**
 * Extract leaves mark: chroma-key cream (+taupe if present), keep gold/bronze,
 * optional mild dilate for fringe, keep ALL significant CCs (not largest-only),
 * feather edges. Returns { rgba, ccStats }.
 */
function extractLeavesMark(raw, width, height) {
  const mask = new Uint8Array(width * height);
  let goldPixels = 0;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (isGoldPixel(raw[o], raw[o + 1], raw[o + 2])) {
      mask[i] = 1;
      goldPixels += 1;
    }
  }

  // Mild dilate for soft fringe only — CC selection is on the undilated gold mask
  // so separate leaves (center) are not dropped by largest-only.
  const { keep: goldKeep, stats: ccBeforeDilate } = keepSignificantComponents(
    mask,
    width,
    height,
    0.05,
  );
  const dil = dilateMask(goldKeep, width, height, 6);
  // After dilate, re-merge any bridging; still keep significant CCs (usually 1 blob).
  const { keep: dilKeep, stats: ccAfterDilate } = keepSignificantComponents(
    dil,
    width,
    height,
    0.05,
  );

  const out = Buffer.alloc(width * height * 4);
  let keptGold = 0;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const r = raw[o];
    const g = raw[o + 1];
    const b = raw[o + 2];
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;

    if (mask[i] && dilKeep[i]) {
      out[o + 3] = 255;
      keptGold += 1;
      continue;
    }
    // Soft fringe only inside dilated neighborhood of kept components
    if (dilKeep[i]) {
      const s = goldScore(r, g, b);
      out[o + 3] = s > 0.15 ? Math.round(255 * s) : 0;
    } else {
      out[o + 3] = 0;
    }
  }
  return {
    rgba: out,
    ccStats: {
      goldPixels,
      keptGold,
      goldRatio: goldPixels / (width * height),
      keptGoldRatio: keptGold / (width * height),
      ccBeforeDilate,
      ccAfterDilate,
    },
  };
}

/** Extract gold tree from dark textured background. */
function extractTreeMark(raw, width, height) {
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const r = raw[o];
    const g = raw[o + 1];
    const b = raw[o + 2];
    const lum = luminance(r, g, b);
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const warm = r - b;

    let alpha = 255;
    if (lum < 28 && chroma < 18) alpha = 0;
    else if (lum < 38 && chroma < 22 && warm < 25) {
      alpha = Math.max(0, Math.round(255 * ((lum - 20) / 18)));
    } else if (warm > 12 && (chroma > 10 || lum > 40)) alpha = 255;
    else if (lum > 45) alpha = 255;
    else alpha = Math.max(0, Math.min(255, Math.round((lum - 25) * 12)));

    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = alpha;
  }
  return out;
}

function alphaBounds(data, width, height, threshold = 16) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 };
  return { minX, minY, maxX, maxY };
}

async function fitWithPadding(rgba, width, height, size, pad = SAFE_PAD) {
  const { minX, minY, maxX, maxY } = alphaBounds(rgba, width, height);
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const cropped = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = ((minY + y) * width + (minX + x)) * 4;
      const di = (y * cw + x) * 4;
      cropped[di] = rgba[si];
      cropped[di + 1] = rgba[si + 1];
      cropped[di + 2] = rgba[si + 2];
      cropped[di + 3] = rgba[si + 3];
    }
  }

  const inner = Math.round(size * (1 - 2 * pad));
  const scale = Math.min(inner / cw, inner / ch);
  const tw = Math.max(1, Math.round(cw * scale));
  const th = Math.max(1, Math.round(ch * scale));
  const left = Math.floor((size - tw) / 2);
  const top = Math.floor((size - th) / 2);

  const resized = await sharp(cropped, { raw: { width: cw, height: ch, channels: 4 } })
    .resize(tw, th, { fit: 'fill', kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const canvas = Buffer.alloc(size * size * 4);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const si = (y * tw + x) * 4;
      const di = ((top + y) * size + (left + x)) * 4;
      canvas[di] = resized[si];
      canvas[di + 1] = resized[si + 1];
      canvas[di + 2] = resized[si + 2];
      canvas[di + 3] = resized[si + 3];
    }
  }
  return { data: canvas, width: size, height: size };
}

async function placeCentered(markPngBuf, size, fraction, { bg = null } = {}) {
  const inner = Math.round(size * fraction);
  const resized = await sharp(markPngBuf)
    .resize(inner, inner, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png(PNG)
    .toBuffer();

  const left = Math.floor((size - inner) / 2);
  const top = Math.floor((size - inner) / 2);
  const base =
    bg == null
      ? { r: 0, g: 0, b: 0, alpha: 0 }
      : { r: bg.r, g: bg.g, b: bg.b, alpha: 255 };

  return sharp({
    create: { width: size, height: size, channels: 4, background: base },
  })
    .composite([{ input: resized, left, top }])
    .png(PNG)
    .toBuffer();
}

async function solidPng(path, size, color) {
  return writePng(
    path,
    sharp({
      create: {
        width: size,
        height: size,
        channels: 3,
        background: { r: color.r, g: color.g, b: color.b },
      },
    }),
  );
}

async function resizeMark(markBuf, size, { opaqueBg = null } = {}) {
  if (opaqueBg) {
    return sharp({
      create: {
        width: size,
        height: size,
        channels: 3,
        background: { r: opaqueBg.r, g: opaqueBg.g, b: opaqueBg.b },
      },
    })
      .composite([
        {
          input: await sharp(markBuf)
            .resize(size, size, {
              fit: 'contain',
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            })
            .png(PNG)
            .toBuffer(),
          left: 0,
          top: 0,
        },
      ])
      .png(PNG)
      .toBuffer();
  }
  return sharp(markBuf)
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png(PNG)
    .toBuffer();
}

async function monochromeFrom(markBuf, size, color = GRAPHITE) {
  const { data, info } = await sharp(markBuf)
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) {
    const a = data[i * 4 + 3];
    out[i * 4] = color.r;
    out[i * 4 + 1] = color.g;
    out[i * 4 + 2] = color.b;
    out[i * 4 + 3] = a;
  }
  return sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png(PNG)
    .toBuffer();
}

async function makeOgImage(markBuf) {
  const W = 1200;
  const H = 630;
  const markSize = 280;
  const mark = await sharp(markBuf)
    .resize(markSize, markSize, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png(PNG)
    .toBuffer();

  const svg = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#252722"/>
  <text x="520" y="300" font-family="Georgia, 'Times New Roman', serif" font-size="96" font-weight="700" fill="${OG_TITLE}">KRONA</text>
  <text x="520" y="370" font-family="system-ui, -apple-system, sans-serif" font-size="28" fill="${OG_SUB}">Business Platform</text>
</svg>`);

  return sharp(svg)
    .composite([
      { input: mark, left: 160, top: Math.floor((H - markSize) / 2) },
    ])
    .png(PNG)
    .toBuffer();
}

async function writeIco(path, pngBuffers) {
  await mkdir(dirname(path), { recursive: true });
  const ico = await toIco(pngBuffers);
  await writeFile(path, ico);
  return ico;
}

async function metaFor(relPath, buf, extra = {}) {
  const entry = {
    path: relPath,
    mimeType: relPath.endsWith('.ico')
      ? 'image/x-icon'
      : relPath.endsWith('.jpg') || relPath.endsWith('.jpeg')
        ? 'image/jpeg'
        : relPath.endsWith('.svg')
          ? 'image/svg+xml'
          : 'image/png',
    sha256: sha256(buf),
    ...extra,
  };
  if (!relPath.endsWith('.ico') && !relPath.endsWith('.svg')) {
    try {
      const info = await sharp(buf).metadata();
      entry.width = info.width;
      entry.height = info.height;
    } catch {
      /* ignore */
    }
  }
  return entry;
}

async function main() {
  console.log('build-brand-assets: start');
  const debugEdge = process.argv.includes('--debug-edge');

  const leavesPath = join(SOURCE, 'logo-leaves-clean.png');
  const treePath = join(SOURCE, 'logo-tree-master.png');

  const leavesRaw = await sharp(leavesPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const treeRaw = await sharp(treePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  console.log('extracting leaves mark from logo-leaves-clean.png…');
  const { rgba: leavesRgba, ccStats } = extractLeavesMark(
    leavesRaw.data,
    leavesRaw.info.width,
    leavesRaw.info.height,
  );
  console.log(
    'CC stats:',
    JSON.stringify(
      {
        goldPixels: ccStats.goldPixels,
        keptGold: ccStats.keptGold,
        goldRatio: Number(ccStats.goldRatio.toFixed(4)),
        keptGoldRatio: Number(ccStats.keptGoldRatio.toFixed(4)),
        before: ccStats.ccBeforeDilate,
        afterDilate: ccStats.ccAfterDilate,
      },
      null,
      2,
    ),
  );
  const leavesFit = await fitWithPadding(
    leavesRgba,
    leavesRaw.info.width,
    leavesRaw.info.height,
    1024,
    SAFE_PAD,
  );
  const markBuf = await writeRawPng(join(BRAND, 'logo-mark.png'), leavesFit);

  // Optional edge debug — only under tmp/ when --debug-edge is passed (never commit).
  if (debugEdge) {
    const { minX, minY, maxX } = alphaBounds(
      leavesRgba,
      leavesRaw.info.width,
      leavesRaw.info.height,
    );
    const cx = Math.floor((minX + maxX) / 2);
    const left = Math.max(0, cx - 80);
    const top = Math.max(0, minY - 5);
    const edge = await sharp(leavesRgba, {
      raw: {
        width: leavesRaw.info.width,
        height: leavesRaw.info.height,
        channels: 4,
      },
    })
      .extract({ left, top, width: 160, height: 160 })
      .resize(640, 640, { kernel: 'nearest' })
      .png(PNG)
      .toBuffer();
    const edgeOnDark = await sharp({
      create: {
        width: 640,
        height: 640,
        channels: 3,
        background: { r: 30, g: 30, b: 30 },
      },
    })
      .composite([{ input: edge }])
      .png(PNG)
      .toBuffer();
    const tmpDir = join(ROOT, 'tmp');
    await mkdir(tmpDir, { recursive: true });
    await writeFile(join(tmpDir, 'edge-crop-debug.png'), edgeOnDark);
    console.log('wrote tmp/edge-crop-debug.png (--debug-edge)');
  }

  console.log('extracting tree mark…');
  const treeRgba = extractTreeMark(
    treeRaw.data,
    treeRaw.info.width,
    treeRaw.info.height,
  );
  const treeFit512 = await fitWithPadding(
    treeRgba,
    treeRaw.info.width,
    treeRaw.info.height,
    512,
    SAFE_PAD,
  );
  const tree512Buf = await sharp(treeFit512.data, {
    raw: { width: 512, height: 512, channels: 4 },
  })
    .png(PNG)
    .toBuffer();

  // --- Root interface logos ---
  const onDarkBuf = await writePng(join(BRAND, 'logo-on-dark.png'), sharp(tree512Buf));
  const onLightBuf = await writePng(join(BRAND, 'logo-on-light.png'), sharp(tree512Buf));
  const monoBuf = await monochromeFrom(tree512Buf, 512);
  await writeFile(join(BRAND, 'logo-monochrome.png'), monoBuf);

  const logoIconBuf = await writePng(join(BRAND, 'logo-icon.png'), sharp(markBuf));
  const appIconBuf = await resizeMark(markBuf, 1024, { opaqueBg: CREAM });
  await writeFile(join(BRAND, 'application-icon.png'), appIconBuf);

  const favPng256 = await resizeMark(markBuf, 256);
  await writeFile(join(BRAND, 'favicon.png'), favPng256);
  const fav16 = await resizeMark(markBuf, 16);
  const fav32 = await resizeMark(markBuf, 32);
  const fav48 = await resizeMark(markBuf, 48);
  const favIco = await writeIco(join(BRAND, 'favicon.ico'), [fav16, fav32, fav48]);

  const masterJpg = await sharp(treePath)
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
  await writeFile(join(BRAND, 'logo-master.jpg'), masterJpg);

  // --- Web ---
  const web = join(BRAND, 'web');
  await mkdir(web, { recursive: true });
  await writeFile(join(web, 'favicon-16.png'), fav16);
  await writeFile(join(web, 'favicon-32.png'), fav32);
  const webFavIco = await writeIco(join(web, 'favicon.ico'), [fav16, fav32, fav48]);

  const apple = await resizeMark(markBuf, 180, { opaqueBg: CREAM });
  await writeFile(join(web, 'apple-touch-icon.png'), apple);

  const icon192 = await resizeMark(markBuf, 192);
  const icon512 = await resizeMark(markBuf, 512);
  await writeFile(join(web, 'icon-192.png'), icon192);
  await writeFile(join(web, 'icon-512.png'), icon512);

  const maskable = await placeCentered(markBuf, 512, 0.8, { bg: CREAM });
  await writeFile(join(web, 'icon-512-maskable.png'), maskable);

  const og = await makeOgImage(markBuf);
  await writeFile(join(web, 'og-image.png'), og);

  // --- Android ---
  const android = join(BRAND, 'android');
  await mkdir(android, { recursive: true });
  const androidLaunchers = {};
  for (const s of [48, 72, 96, 144, 192]) {
    const buf = await resizeMark(markBuf, s);
    await writeFile(join(android, `ic_launcher-${s}.png`), buf);
    androidLaunchers[s] = buf;
  }
  const fg = await placeCentered(markBuf, 432, 0.66, { bg: null });
  await writeFile(join(android, 'ic_launcher_foreground.png'), fg);
  const androidBg = await solidPng(
    join(android, 'ic_launcher_background.png'),
    432,
    CREAM,
  );

  // --- iOS ---
  const ios = join(BRAND, 'ios');
  await mkdir(ios, { recursive: true });
  const ios1024 = await resizeMark(markBuf, 1024, { opaqueBg: CREAM });
  await writeFile(join(ios, 'AppIcon-1024.png'), ios1024);

  // --- Desktop ---
  const desktop = join(BRAND, 'desktop');
  await mkdir(desktop, { recursive: true });
  const dPngs = [];
  for (const s of [16, 32, 48, 64, 128, 256]) {
    dPngs.push(await resizeMark(markBuf, s));
  }
  const deskIco = await writeIco(join(desktop, 'icon.ico'), dPngs);
  const desk512 = await resizeMark(markBuf, 512);
  const desk1024 = await resizeMark(markBuf, 1024);
  await writeFile(join(desktop, 'icon-512.png'), desk512);
  await writeFile(join(desktop, 'icon-1024.png'), desk1024);

  // --- Manifest ---
  const files = {
    logoMaster: await metaFor('assets/brand/logo-master.jpg', masterJpg, {
      role: 'company-tree-master',
      derivedFrom: 'assets/brand/source/logo-tree-master.png',
    }),
    logoMonochrome: await metaFor('assets/brand/logo-monochrome.png', monoBuf, {
      role: 'tree-silhouette',
    }),
    logoIcon: await metaFor('assets/brand/logo-icon.png', logoIconBuf, {
      role: 'leaves-mark-transparent',
      derivedFrom: 'assets/brand/source/logo-leaves-clean.png',
    }),
    favicon: {
      ...(await metaFor('assets/brand/favicon.png', favPng256)),
      icoPath: 'assets/brand/favicon.ico',
      icoSha256: sha256(favIco),
    },
    applicationIcon: await metaFor(
      'assets/brand/application-icon.png',
      appIconBuf,
      { backgroundToken: '#F3F1EB' },
    ),
    logoOnDark: await metaFor('assets/brand/logo-on-dark.png', onDarkBuf, {
      backgroundToken: '#252722',
      role: 'tree-transparent',
    }),
    logoOnLight: await metaFor('assets/brand/logo-on-light.png', onLightBuf, {
      backgroundToken: '#F3F1EB',
      role: 'tree-transparent',
    }),
    logoMark: await metaFor('assets/brand/logo-mark.png', markBuf, {
      role: 'leaves-extracted',
      safeArea: '7%',
      derivedFrom: 'assets/brand/source/logo-leaves-clean.png',
      derivation:
        'gold/bronze mask; cream reject; keep CCs >=5% of largest (center leaf); mild dilate fringe; 7% pad',
    }),
  };

  try {
    const svgBuf = await readFile(join(BRAND, 'logo-mark.svg'));
    files.logoMarkVector = await metaFor('assets/brand/logo-mark.svg', svgBuf, {
      approvalStatus: 'derived-pending-designer-review',
      note: 'legacy vector; not regenerated by build-brand-assets.mjs',
    });
  } catch {
    /* no svg */
  }

  const extras = [
    ['webFaviconIco', 'assets/brand/web/favicon.ico', webFavIco],
    ['webFavicon16', 'assets/brand/web/favicon-16.png', fav16],
    ['webFavicon32', 'assets/brand/web/favicon-32.png', fav32],
    ['appleTouchIcon', 'assets/brand/web/apple-touch-icon.png', apple],
    ['webIcon192', 'assets/brand/web/icon-192.png', icon192],
    ['webIcon512', 'assets/brand/web/icon-512.png', icon512],
    ['webIcon512Maskable', 'assets/brand/web/icon-512-maskable.png', maskable],
    ['ogImage', 'assets/brand/web/og-image.png', og],
    ['androidLauncher48', 'assets/brand/android/ic_launcher-48.png', androidLaunchers[48]],
    ['androidLauncher72', 'assets/brand/android/ic_launcher-72.png', androidLaunchers[72]],
    ['androidLauncher96', 'assets/brand/android/ic_launcher-96.png', androidLaunchers[96]],
    ['androidLauncher144', 'assets/brand/android/ic_launcher-144.png', androidLaunchers[144]],
    ['androidLauncher192', 'assets/brand/android/ic_launcher-192.png', androidLaunchers[192]],
    ['androidForeground', 'assets/brand/android/ic_launcher_foreground.png', fg],
    ['androidBackground', 'assets/brand/android/ic_launcher_background.png', androidBg],
    ['iosAppIcon1024', 'assets/brand/ios/AppIcon-1024.png', ios1024],
    ['desktopIconIco', 'assets/brand/desktop/icon.ico', deskIco],
    ['desktopIcon512', 'assets/brand/desktop/icon-512.png', desk512],
    ['desktopIcon1024', 'assets/brand/desktop/icon-1024.png', desk1024],
  ];

  for (const [key, rel, buf] of extras) {
    files[key] = await metaFor(rel, buf);
  }

  const manifest = {
    schemaVersion: 1,
    brandVersion: '1.1.0',
    productName: 'Business Platform',
    status: 'regenerated-from-owner-sources',
    approvedAt: '2026-09-05',
    source:
      'assets/brand/source/logo-tree-master.png + logo-leaves-clean.png',
    safeArea: '7% of normalized square canvas',
    generator: 'scripts/build-brand-assets.mjs',
    assets: files,
  };

  const manifestPath = join(BRAND, 'brand-assets.json');
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('wrote', relative(ROOT, manifestPath));
  console.log('build-brand-assets: done');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
