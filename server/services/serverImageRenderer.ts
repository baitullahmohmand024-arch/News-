import sharp from 'sharp';
import type { ContentLanguage, GraphicFormat, GraphicTemplate, VisualConcept } from '../../src/types.ts';

export interface ServerRenderOptions {
  brandName: string;
  concept: VisualConcept;
  sourceName: string;
  publishedLabel: string;
  language: ContentLanguage;
  format: GraphicFormat;
  template: GraphicTemplate;
  outputType?: 'jpeg' | 'png';
}

export interface RenderedImageResult {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  byteSize: number;
}

const DIMENSIONS: Record<GraphicFormat, { width: number; height: number }> = {
  landscape: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
};

const ACCENT_HEX: Record<VisualConcept['accentStyle'], string> = {
  gold: '#D6A64B',
  crimson: '#C94A4A',
  emerald: '#3B9E7B',
  slate: '#9BA8BA',
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTextByChars(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const remaining = words.slice(i).join(' ');
        lines.push(
          remaining.length > maxCharsPerLine
            ? `${remaining.slice(0, Math.max(4, maxCharsPerLine - 1)).trim()}…`
            : remaining,
        );
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function buildMotifSvg(
  motif: VisualConcept['motif'],
  cx: number,
  cy: number,
  r: number,
  color: string,
): string {
  if (motif === 'globe' || motif === 'broadcast') {
    return `
      <g stroke="${color}" stroke-width="1.5" fill="none" opacity="0.16">
        <circle cx="${cx}" cy="${cy}" r="${r * 0.25}" />
        <circle cx="${cx}" cy="${cy}" r="${r * 0.5}" />
        <circle cx="${cx}" cy="${cy}" r="${r * 0.75}" />
        <circle cx="${cx}" cy="${cy}" r="${r}" />
        <ellipse cx="${cx}" cy="${cy}" rx="${r * 0.46}" ry="${r}" />
        <line x1="${cx - r}" y1="${cy}" x2="${cx + r}" y2="${cy}" />
        <line x1="${cx}" y1="${cy - r}" x2="${cx}" y2="${cy + r}" />
      </g>`;
  }
  if (motif === 'chart') {
    const bars = [0.32, 0.54, 0.42, 0.7, 0.62, 0.88, 0.76];
    const bw = (r * 1.6) / bars.length;
    const sx = cx - r * 0.8;
    const by = cy + r * 0.6;
    const rects = bars
      .map((h, i) => {
        const bh = r * 1.1 * h;
        return `<rect x="${(sx + i * bw + 4).toFixed(1)}" y="${(by - bh).toFixed(1)}" width="${(bw - 8).toFixed(1)}" height="${bh.toFixed(1)}" />`;
      })
      .join('');
    return `<g stroke="${color}" stroke-width="1.5" fill="none" opacity="0.18">${rects}</g>`;
  }
  if (motif === 'circuit') {
    const step = r / 3;
    const lines: string[] = [];
    for (let i = -2; i <= 2; i++) {
      lines.push(`<line x1="${cx + i * step}" y1="${cy - r}" x2="${cx + i * step}" y2="${cy + r}" />`);
      lines.push(`<line x1="${cx - r}" y1="${cy + i * step}" x2="${cx + r}" y2="${cy + i * step}" />`);
    }
    const dots: string[] = [];
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        dots.push(`<circle cx="${cx + x * step}" cy="${cy + y * step}" r="4.5" fill="${color}" />`);
      }
    }
    return `<g stroke="${color}" stroke-width="1.2" opacity="0.16">${lines.join('')}${dots.join('')}</g>`;
  }
  const s = r * 0.92;
  return `
    <g stroke="${color}" stroke-width="1.5" fill="none" opacity="0.15">
      <circle cx="${cx}" cy="${cy}" r="${r}" />
      <circle cx="${cx}" cy="${cy}" r="${r * 0.68}" />
      <rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" transform="rotate(45 ${cx} ${cy})" />
    </g>`;
}

export async function renderServerEditorialImage(
  opts: ServerRenderOptions,
): Promise<RenderedImageResult> {
  const { width, height } = DIMENSIONS[opts.format];
  const isUrdu = opts.language === 'ur';
  const accent = ACCENT_HEX[opts.concept.accentStyle] ?? '#D6A64B';
  const safeMood = /^#[0-9a-fA-F]{6}$/.test(opts.concept.moodColor || '')
    ? opts.concept.moodColor
    : '#0B1424';
  const baseDark = opts.template === 'breaking' ? '#170E14' : safeMood;
  const secondaryDark = opts.template === 'breaking' ? '#2A141C' : '#101C30';
  const topBarColor = opts.template === 'breaking' ? '#C94A4A' : accent;

  const padX = Math.round(width * 0.075);
  const padY = Math.round(height * 0.085);
  const insetX = Math.round(padX * 0.48);
  const insetY = Math.round(padY * 0.48);
  const insetW = width - insetX * 2;
  const insetH = height - insetY * 2;

  const isCentered = opts.template === 'masthead';
  const textAnchor = isCentered ? 'middle' : isUrdu ? 'end' : 'start';
  const anchorX = isCentered ? Math.round(width / 2) : isUrdu ? width - padX : padX;

  const maxCharsHeadline =
    opts.template === 'split'
      ? isUrdu ? 26 : 24
      : opts.format === 'landscape'
        ? isUrdu ? 36 : 32
        : isUrdu ? 30 : 25;

  const maxLines = opts.format === 'landscape' ? 4 : 5;
  const headlineLines = wrapTextByChars(opts.concept.graphicHeadline || 'TrendPulse AI', maxCharsHeadline, maxLines);

  let headlineFontSize =
    opts.format === 'landscape'
      ? isUrdu ? 46 : 52
      : opts.format === 'square'
        ? isUrdu ? 54 : 60
        : isUrdu ? 58 : 64;

  if (headlineLines.length >= 4) {
    headlineFontSize = Math.round(headlineFontSize * 0.84);
  }
  const headlineLineHeight = Math.round(headlineFontSize * (isUrdu ? 1.55 : 1.2));

  const subFontSize = opts.format === 'landscape' ? 22 : 26;
  const subLines = opts.concept.subline
    ? wrapTextByChars(opts.concept.subline, isUrdu ? 52 : 54, 2)
    : [];
  const subLineHeight = Math.round(subFontSize * (isUrdu ? 1.55 : 1.4));

  const kickerFontSize = opts.format === 'landscape' ? 20 : 24;
  const kickerText =
    opts.template === 'breaking'
      ? isUrdu
        ? `اہم خبر · ${opts.concept.kicker}`
        : `Breaking · ${opts.concept.kicker}`
      : opts.concept.kicker;

  const totalBlockH =
    kickerFontSize +
    28 +
    headlineLines.length * headlineLineHeight +
    (subLines.length > 0 ? 26 + subLines.length * subLineHeight : 0);

  const usableTop = padY + 68;
  const usableBottom = height - padY - 64;
  let cursorY = Math.max(usableTop, Math.round(usableTop + (usableBottom - usableTop - totalBlockH) / 2));

  const kickerY = cursorY + kickerFontSize;
  cursorY += kickerFontSize + (isUrdu ? 32 : 28);

  const shortRuleSvg =
    opts.template === 'masthead' || opts.template === 'minimal'
      ? `<rect x="${isCentered ? width / 2 - 28 : isUrdu ? width - padX - 56 : padX}" y="${cursorY - 14}" width="56" height="2.5" fill="${accent}" />`
      : '';

  const headlineFontFamily = isUrdu
    ? "'Noto Naskh Arabic', 'Noto Sans Arabic', serif"
    : "Georgia, 'DejaVu Serif', serif";
  const sansFontFamily = isUrdu
    ? "'Noto Naskh Arabic', 'Noto Sans Arabic', sans-serif"
    : "'DejaVu Sans', Arial, sans-serif";

  const headlineSvg = headlineLines
    .map((line, i) => {
      const y = cursorY + headlineFontSize + i * headlineLineHeight;
      return `<text x="${anchorX}" y="${y}" text-anchor="${textAnchor}" direction="${isUrdu ? 'rtl' : 'ltr'}" font-family="${headlineFontFamily}" font-size="${headlineFontSize}" font-weight="700" fill="#F8F7F3">${escapeXml(line)}</text>`;
    })
    .join('\n');

  cursorY += headlineLines.length * headlineLineHeight + (isUrdu ? 24 : 26);

  const sublineSvg = subLines
    .map((line, i) => {
      const y = cursorY + subFontSize + i * subLineHeight;
      return `<text x="${anchorX}" y="${y}" text-anchor="${textAnchor}" direction="${isUrdu ? 'rtl' : 'ltr'}" font-family="${sansFontFamily}" font-size="${subFontSize}" font-weight="400" fill="#C3CDD9">${escapeXml(line)}</text>`;
    })
    .join('\n');

  const motifX =
    opts.template === 'masthead'
      ? Math.round(width * 0.5)
      : isUrdu
        ? Math.round(width * 0.18)
        : Math.round(width * 0.84);
  const motifY = Math.round(height * 0.48);
  const motifR = Math.round(Math.min(width, height) * 0.35);

  const splitPanelSvg =
    opts.template === 'split'
      ? (() => {
          const pw = Math.round(width * 0.28);
          const px = isUrdu ? insetX : width - insetX - pw;
          return `<rect x="${px}" y="${insetY + 3}" width="${pw}" height="${insetH - 3}" fill="#17263B" opacity="0.52" />`;
        })()
      : '';

  const gridLines: string[] = [];
  for (let x = 64; x < width; x += 64) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}" />`);
  }

  const footerY = height - padY - 10;
  const sourceLabel = isUrdu ? `ذریعہ: ${opts.sourceName}` : `Source: ${opts.sourceName}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${baseDark}" />
        <stop offset="55%" stop-color="${secondaryDark}" />
        <stop offset="100%" stop-color="#080F1C" />
      </linearGradient>
      <radialGradient id="glow" cx="${isUrdu ? '20%' : '82%'}" cy="24%" r="65%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.18" />
        <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
      </radialGradient>
    </defs>

    <rect width="${width}" height="${height}" fill="url(#bg)" />
    <rect width="${width}" height="${height}" fill="url(#glow)" />

    <g stroke="#F8F7F3" stroke-opacity="0.03" stroke-width="1">${gridLines.join('')}</g>

    ${splitPanelSvg}
    ${buildMotifSvg(opts.concept.motif, motifX, motifY, motifR, accent)}

    <!-- Inset frame & top accent rule -->
    <rect x="${insetX}" y="${insetY}" width="${insetW}" height="${insetH}" fill="none" stroke="#F8F7F3" stroke-opacity="0.14" stroke-width="1" />
    <rect x="${insetX}" y="${insetY}" width="${insetW}" height="${opts.template === 'breaking' ? 6 : 3}" fill="${topBarColor}" />

    <!-- Top Masthead -->
    <text x="${padX}" y="${padY + 18}" font-family="Georgia, 'DejaVu Serif', serif" font-size="${Math.round(width * 0.021)}" font-weight="700" fill="#F8F7F3">${escapeXml(opts.brandName || 'TrendPulse AI')}</text>
    <text x="${width - padX}" y="${padY + 18}" text-anchor="end" font-family="'DejaVu Sans Mono', monospace" font-size="${Math.round(width * 0.013)}" fill="#9BA8BA">${escapeXml(opts.publishedLabel)}</text>
    <line x1="${padX}" y1="${padY + 38}" x2="${width - padX}" y2="${padY + 38}" stroke="#F8F7F3" stroke-opacity="0.15" stroke-width="1" />

    <!-- Category Kicker -->
    <text x="${anchorX}" y="${kickerY}" text-anchor="${textAnchor}" direction="${isUrdu ? 'rtl' : 'ltr'}" font-family="${sansFontFamily}" font-size="${kickerFontSize}" font-weight="700" fill="${opts.template === 'breaking' ? '#F07070' : accent}">${escapeXml(kickerText)}</text>

    ${shortRuleSvg}

    <!-- Headline -->
    ${headlineSvg}

    <!-- Subline -->
    ${sublineSvg}

    <!-- Footer attribution -->
    <line x1="${padX}" y1="${footerY - 28}" x2="${width - padX}" y2="${footerY - 28}" stroke="#F8F7F3" stroke-opacity="0.15" stroke-width="1" />
    <text x="${isUrdu ? width - padX : padX}" y="${footerY}" text-anchor="${isUrdu ? 'end' : 'start'}" direction="${isUrdu ? 'rtl' : 'ltr'}" font-family="${sansFontFamily}" font-size="${Math.round(width * 0.0155)}" fill="#9BA8BA">${escapeXml(sourceLabel)}</text>
    <text x="${isUrdu ? padX : width - padX}" y="${footerY}" text-anchor="${isUrdu ? 'start' : 'end'}" font-family="'DejaVu Sans Mono', monospace" font-size="${Math.round(width * 0.0125)}" fill="${accent}">${isUrdu ? 'Urdu Edition' : 'Editorial Desk'}</text>
  </svg>`;

  const svgBuf = Buffer.from(svg, 'utf8');
  const usePng = opts.outputType === 'png';

  const buffer = usePng
    ? await sharp(svgBuf).png({ compressionLevel: 9 }).toBuffer()
    : await sharp(svgBuf).jpeg({ quality: 86, mozjpeg: true }).toBuffer();

  return {
    buffer,
    mimeType: usePng ? 'image/png' : 'image/jpeg',
    width,
    height,
    byteSize: buffer.length,
  };
}

export async function compressDataUrlToJpeg(dataUrl: string): Promise<RenderedImageResult> {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  const input = Buffer.from(match[2], 'base64');
  let quality = 86;
  let buffer = await sharp(input).jpeg({ quality, mozjpeg: true }).toBuffer();

  // Guarantee under 650 KB so Firestore free-tier media_assets doc never fails the 1 MB cap
  while (buffer.length > 650_000 && quality >= 50) {
    quality -= 10;
    buffer = await sharp(input).jpeg({ quality, mozjpeg: true }).toBuffer();
  }

  const meta = await sharp(buffer).metadata();
  return {
    buffer,
    mimeType: 'image/jpeg',
    width: meta.width || 1200,
    height: meta.height || 630,
    byteSize: buffer.length,
  };
}
