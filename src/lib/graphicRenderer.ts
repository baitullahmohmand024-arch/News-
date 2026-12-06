import type { ContentLanguage, GraphicFormat, GraphicTemplate, VisualConcept } from '../types';

export interface RenderGraphicOptions {
  brandName: string;
  concept: VisualConcept;
  sourceName: string;
  publishedLabel: string;
  language: ContentLanguage;
  format: GraphicFormat;
  template: GraphicTemplate;
  backdropImage?: HTMLImageElement | null;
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

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        let clipped = rest;
        while (ctx.measureText(`${clipped}…`).width > maxWidth && clipped.length > 4) {
          clipped = clipped.slice(0, -1).trim();
        }
        lines.push(clipped.length < rest.length ? `${clipped}…` : clipped);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawSubtleMotif(
  ctx: CanvasRenderingContext2D,
  motif: VisualConcept['motif'],
  cx: number,
  cy: number,
  radius: number,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;

  if (motif === 'globe' || motif === 'broadcast') {
    ctx.globalAlpha = 0.14;
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (radius / 4) * i, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius * 0.48, radius, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();
  } else if (motif === 'chart') {
    ctx.globalAlpha = 0.16;
    const bars = [0.35, 0.55, 0.42, 0.72, 0.64, 0.9, 0.78];
    const barW = (radius * 1.6) / bars.length;
    const startX = cx - radius * 0.8;
    const baseY = cy + radius * 0.6;
    bars.forEach((h, idx) => {
      const bh = radius * 1.1 * h;
      ctx.strokeRect(startX + idx * barW + 4, baseY - bh, barW - 8, bh);
    });
  } else if (motif === 'circuit') {
    ctx.globalAlpha = 0.14;
    const step = radius / 3;
    for (let x = -2; x <= 2; x++) {
      ctx.beginPath();
      ctx.moveTo(cx + x * step, cy - radius);
      ctx.lineTo(cx + x * step, cy + radius);
      ctx.stroke();
    }
    for (let y = -2; y <= 2; y++) {
      ctx.beginPath();
      ctx.moveTo(cx - radius, cy + y * step);
      ctx.lineTo(cx + radius, cy + y * step);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.25;
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        ctx.beginPath();
        ctx.arc(cx + x * step, cy + y * step, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Refined editorial concentric compass / diamond grid
    ctx.globalAlpha = 0.13;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    const s = radius * 0.95;
    ctx.strokeRect(-s / 2, -s / 2, s, s);
    ctx.restore();
  }

  ctx.restore();
}

export function renderEditorialGraphic(
  canvas: HTMLCanvasElement,
  opts: RenderGraphicOptions,
): string {
  const { width, height } = DIMENSIONS[opts.format];
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const isUrdu = opts.language === 'ur';
  const accent = ACCENT_HEX[opts.concept.accentStyle] ?? '#D6A64B';
  const baseDark = opts.template === 'breaking' ? '#170E14' : opts.concept.moodColor || '#0B1424';
  const secondaryDark = opts.template === 'breaking' ? '#2A141C' : '#101C30';

  // 1. Background fill
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, baseDark);
  bgGrad.addColorStop(0.55, secondaryDark);
  bgGrad.addColorStop(1, '#080F1C');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient radial glow
  const glow = ctx.createRadialGradient(
    isUrdu ? width * 0.2 : width * 0.82,
    height * 0.24,
    20,
    isUrdu ? width * 0.2 : width * 0.82,
    height * 0.24,
    Math.max(width, height) * 0.65,
  );
  glow.addColorStop(0, `${accent}24`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // 2. Optional user-uploaded licensed backdrop photo with measured editorial scrim
  if (opts.backdropImage) {
    const img = opts.backdropImage;
    const scale = Math.max(width / img.width, height / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = (width - dw) / 2;
    const dy = (height - dh) / 2;
    ctx.save();
    ctx.globalAlpha = opts.template === 'split' ? 0.55 : 0.34;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();

    const scrim = ctx.createLinearGradient(0, 0, 0, height);
    scrim.addColorStop(0, 'rgba(11, 20, 36, 0.72)');
    scrim.addColorStop(0.5, 'rgba(11, 20, 36, 0.78)');
    scrim.addColorStop(1, 'rgba(8, 15, 28, 0.94)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Architectural vector motif
    const motifX =
      opts.template === 'masthead'
        ? width * 0.5
        : isUrdu
          ? width * 0.18
          : width * 0.84;
    const motifY = opts.template === 'masthead' ? height * 0.52 : height * 0.46;
    const motifR = Math.min(width, height) * (opts.template === 'split' ? 0.42 : 0.36);
    drawSubtleMotif(ctx, opts.concept.motif, motifX, motifY, motifR, accent);
  }

  // Fine editorial paper grain (subtle hairline grid)
  ctx.save();
  ctx.strokeStyle = 'rgba(248, 247, 243, 0.03)';
  ctx.lineWidth = 1;
  const gridGap = 64;
  for (let x = gridGap; x < width; x += gridGap) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  ctx.restore();

  const padX = Math.round(width * 0.075);
  const padY = Math.round(height * 0.085);

  // Outer editorial inset frame
  ctx.strokeStyle = 'rgba(248, 247, 243, 0.13)';
  ctx.lineWidth = 1;
  ctx.strokeRect(padX * 0.48, padY * 0.48, width - padX * 0.96, height - padY * 0.96);

  // Top hairline gold rule
  ctx.fillStyle = opts.template === 'breaking' ? '#C94A4A' : accent;
  ctx.fillRect(padX * 0.48, padY * 0.48, width - padX * 0.96, opts.template === 'breaking' ? 6 : 3);

  // Split template subtle side panel
  if (opts.template === 'split') {
    const panelW = Math.round(width * 0.28);
    const panelX = isUrdu ? padX * 0.48 : width - padX * 0.48 - panelW;
    ctx.fillStyle = 'rgba(23, 38, 59, 0.52)';
    ctx.fillRect(panelX, padY * 0.48 + 3, panelW, height - padY * 0.96 - 3);
    ctx.strokeStyle = 'rgba(248, 247, 243, 0.08)';
    ctx.beginPath();
    ctx.moveTo(isUrdu ? panelX + panelW : panelX, padY * 0.48);
    ctx.lineTo(isUrdu ? panelX + panelW : panelX, height - padY * 0.48);
    ctx.stroke();
  }

  // 3. Top Header: Brand wordmark + Date
  ctx.save();
  ctx.direction = 'ltr';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(width * 0.02)}px "Fraunces", Georgia, serif`;
  ctx.fillStyle = '#F8F7F3';
  ctx.textAlign = 'left';
  ctx.fillText(opts.brandName || 'TrendPulse AI', padX, padY + 12);

  ctx.font = `500 ${Math.round(width * 0.013)}px "IBM Plex Mono", monospace`;
  ctx.fillStyle = '#9BA8BA';
  ctx.textAlign = 'right';
  ctx.fillText(opts.publishedLabel, width - padX, padY + 12);

  // Divider under masthead
  ctx.strokeStyle = 'rgba(248, 247, 243, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, padY + 38);
  ctx.lineTo(width - padX, padY + 38);
  ctx.stroke();
  ctx.restore();

  // 4. Text region calculation
  const isCentered = opts.template === 'masthead';
  const maxTextWidth =
    opts.template === 'split'
      ? width - padX * 2 - Math.round(width * 0.28) - 24
      : isCentered
        ? width - padX * 2.5
        : width - padX * 2.15;

  const anchorX = isCentered
    ? width / 2
    : isUrdu
      ? width - padX
      : padX;

  ctx.save();
  ctx.direction = isUrdu ? 'rtl' : 'ltr';
  ctx.textAlign = isCentered ? 'center' : isUrdu ? 'right' : 'left';
  ctx.textBaseline = 'top';

  // Category Kicker (clean unboxed text — zero-pill editorial discipline)
  const kickerSize = Math.round(
    (opts.format === 'landscape' ? 20 : 24) * (isUrdu ? 1.1 : 1),
  );
  ctx.font = isUrdu
    ? `700 ${kickerSize}px "Noto Naskh Arabic", serif`
    : `600 ${kickerSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = opts.template === 'breaking' ? '#F07070' : accent;

  const kickerText = opts.template === 'breaking'
    ? (isUrdu ? `اہم خبر · ${opts.concept.kicker}` : `Breaking · ${opts.concept.kicker}`)
    : opts.concept.kicker;

  // Headline sizing
  const baseHeadlineSize =
    opts.format === 'landscape'
      ? isUrdu ? 46 : 54
      : opts.format === 'square'
        ? isUrdu ? 56 : 64
        : isUrdu ? 60 : 68;

  let headlineSize = baseHeadlineSize;
  const maxLines = opts.format === 'landscape' ? 4 : 5;
  let headlineLines: string[] = [];

  for (let shrink = 0; shrink < 4; shrink++) {
    ctx.font = isUrdu
      ? `700 ${headlineSize}px "Noto Naskh Arabic", serif`
      : `600 ${headlineSize}px "Fraunces", Georgia, serif`;
    headlineLines = wrapLines(ctx, opts.concept.graphicHeadline, maxTextWidth, maxLines);
    if (headlineLines.length <= (opts.format === 'landscape' ? 3 : 4)) break;
    headlineSize = Math.round(headlineSize * 0.88);
  }

  const lineHeight = Math.round(headlineSize * (isUrdu ? 1.55 : 1.18));
  const subSize = Math.round(
    (opts.format === 'landscape' ? 21 : 25) * (isUrdu ? 1.05 : 1),
  );
  ctx.font = isUrdu
    ? `400 ${subSize}px "Noto Naskh Arabic", serif`
    : `400 ${subSize}px "Plus Jakarta Sans", sans-serif`;
  const subLines = opts.concept.subline
    ? wrapLines(ctx, opts.concept.subline, maxTextWidth, 2)
    : [];
  const subLineHeight = Math.round(subSize * (isUrdu ? 1.6 : 1.42));

  const totalBlockHeight =
    kickerSize +
    22 +
    headlineLines.length * lineHeight +
    (subLines.length > 0 ? 24 + subLines.length * subLineHeight : 0);

  const usableTop = padY + 62;
  const usableBottom = height - padY - 56;
  let cursorY = Math.max(usableTop, usableTop + (usableBottom - usableTop - totalBlockHeight) / 2);

  // Render kicker
  ctx.font = isUrdu
    ? `700 ${kickerSize}px "Noto Naskh Arabic", serif`
    : `600 ${kickerSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = opts.template === 'breaking' ? '#F07070' : accent;
  ctx.fillText(kickerText, anchorX, cursorY);
  cursorY += kickerSize + (isUrdu ? 26 : 22);

  // Subtle short rule above headline for minimal & masthead templates
  if (opts.template === 'masthead' || opts.template === 'minimal') {
    const rw = 56;
    const rx = isCentered ? width / 2 - rw / 2 : isUrdu ? width - padX - rw : padX;
    ctx.fillStyle = accent;
    ctx.fillRect(rx, cursorY - 12, rw, 2);
  }

  // Render headline
  ctx.font = isUrdu
    ? `700 ${headlineSize}px "Noto Naskh Arabic", serif`
    : `600 ${headlineSize}px "Fraunces", Georgia, serif`;
  ctx.fillStyle = '#F8F7F3';
  for (const line of headlineLines) {
    ctx.fillText(line, anchorX, cursorY);
    cursorY += lineHeight;
  }

  // Render subline
  if (subLines.length > 0) {
    cursorY += isUrdu ? 18 : 22;
    ctx.font = isUrdu
      ? `400 ${subSize}px "Noto Naskh Arabic", serif`
      : `400 ${subSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#C3CDD9';
    for (const line of subLines) {
      ctx.fillText(line, anchorX, cursorY);
      cursorY += subLineHeight;
    }
  }
  ctx.restore();

  // 5. Footer: Source attribution & edition line
  const footerY = height - padY - 12;
  ctx.save();
  ctx.strokeStyle = 'rgba(248, 247, 243, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, footerY - 26);
  ctx.lineTo(width - padX, footerY - 26);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = isUrdu
    ? `600 ${Math.round(width * 0.016)}px "Noto Naskh Arabic", serif`
    : `500 ${Math.round(width * 0.014)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#9BA8BA';
  ctx.direction = isUrdu ? 'rtl' : 'ltr';
  ctx.textAlign = isUrdu ? 'right' : 'left';
  ctx.fillText(
    isUrdu ? `ذریعہ: ${opts.sourceName}` : `Source: ${opts.sourceName}`,
    isUrdu ? width - padX : padX,
    footerY,
  );

  ctx.direction = 'ltr';
  ctx.font = `500 ${Math.round(width * 0.0125)}px "IBM Plex Mono", monospace`;
  ctx.fillStyle = accent;
  ctx.textAlign = isUrdu ? 'left' : 'right';
  ctx.fillText(
    isUrdu ? 'Urdu Edition' : 'Editorial Desk',
    isUrdu ? padX : width - padX,
    footerY,
  );
  ctx.restore();

  return canvas.toDataURL('image/png');
}
