import type { ChartPayload } from './types.ts';
import { formatCompactMetric } from './workbenchEngine.ts';

export interface DashboardExportKpi {
  label: string;
  value: string;
  sublabel: string;
}

export interface DashboardExportItem {
  id: string;
  title: string;
  subtitle: string;
  colSpan: 4 | 6 | 8 | 12;
  containerEl: HTMLDivElement | null;
  payload: ChartPayload;
}

interface ThemeTokens {
  bg: string;
  surface: string;
  surfaceAlt: string;
  fg: string;
  muted: string;
  border: string;
  borderStrong: string;
  accent: string;
  accentText: string;
  fontSans: string;
  fontMono: string;
}

function readThemeTokens(): ThemeTokens {
  const styles = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    bg: get('--bg', '#FAFAF9'),
    surface: get('--surface', '#FFFFFF'),
    surfaceAlt: get('--surface-alt', '#F4F4F2'),
    fg: get('--fg', '#18181B'),
    muted: get('--muted', '#57534E'),
    border: get('--border', '#E7E5E4'),
    borderStrong: get('--border-strong', '#D6D3D1'),
    accent: get('--accent', '#0F766E'),
    accentText: get('--accent-text', '#115E59'),
    fontSans: get('--font-sans', 'Plus Jakarta Sans, system-ui, -apple-system, sans-serif'),
    fontMono: get('--font-mono', 'JetBrains Mono, ui-monospace, monospace'),
  };
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeFileSlug(raw: string, fallback = 'visual'): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return slug || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Extracts a Recharts <svg class="recharts-surface"> inside a card container,
 * resolves all CSS variables, and returns clean standalone SVG markup + natural dimensions.
 */
function extractCleanChartSvg(
  container: HTMLDivElement | null,
  tokens: ThemeTokens,
): { svgMarkup: string; width: number; height: number } | null {
  if (!container) return null;
  const svgEl = container.querySelector('svg.recharts-surface') as SVGSVGElement | null;
  if (!svgEl) return null;

  const rect = svgEl.getBoundingClientRect();
  const width = Math.max(360, Math.round(rect.width || Number(svgEl.getAttribute('width')) || 600));
  const height = Math.max(200, Math.round(rect.height || Number(svgEl.getAttribute('height')) || 300));

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  let serialized = new XMLSerializer().serializeToString(clone);
  serialized = serialized
    .replace(/var\(--fg\)/g, tokens.fg)
    .replace(/var\(--muted\)/g, tokens.muted)
    .replace(/var\(--border-strong\)/g, tokens.borderStrong)
    .replace(/var\(--border\)/g, tokens.border)
    .replace(/var\(--surface-alt\)/g, tokens.surfaceAlt)
    .replace(/var\(--surface\)/g, tokens.surface)
    .replace(/var\(--bg\)/g, tokens.bg)
    .replace(/var\(--accent-text\)/g, tokens.accentText)
    .replace(/var\(--accent\)/g, tokens.accent)
    .replace(/var\(--font-sans\)/g, tokens.fontSans)
    .replace(/var\(--font-mono\)/g, tokens.fontMono);

  return { svgMarkup: serialized, width, height };
}

/**
 * Builds a complete, publication-ready framed SVG card containing:
 * - Rounded card background & subtle border
 * - Title, subtitle, and optional active filter note
 * - Embedded crisp vector chart
 * - Clean date footer
 */
export function buildPresentableChartSvg(
  container: HTMLDivElement | null,
  title: string,
  subtitle?: string,
  filterSummary?: string,
): { svg: string; width: number; height: number } | null {
  const tokens = readThemeTokens();
  const extracted = extractCleanChartSvg(container, tokens);
  if (!extracted) return null;

  const padX = 28;
  const headerH = subtitle || filterSummary ? 74 : 56;
  const footerH = 34;
  const cardW = extracted.width + padX * 2;
  const cardH = headerH + extracted.height + footerH;

  // Strip XML declaration from inner SVG if present and embed via nested <svg>
  const innerSvg = extracted.svgMarkup.replace(/^<\?xml[^>]*\?>\s*/i, '');
  const metaLine = [subtitle, filterSummary ? `Filter: ${filterSummary}` : '']
    .filter(Boolean)
    .join(' · ');
  const dateLabel = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${cardW}" height="${cardH}" viewBox="0 0 ${cardW} ${cardH}">
  <rect x="0" y="0" width="${cardW}" height="${cardH}" rx="14" fill="${tokens.surface}" stroke="${tokens.border}" stroke-width="1.5" />
  <text x="${padX}" y="32" font-family="${escapeXml(tokens.fontSans)}" font-size="16" font-weight="700" fill="${tokens.fg}">${escapeXml(title)}</text>
  ${
    metaLine
      ? `<text x="${padX}" y="52" font-family="${escapeXml(tokens.fontMono)}" font-size="11.5" fill="${tokens.muted}">${escapeXml(metaLine)}</text>`
      : ''
  }
  <line x1="${padX}" y1="${headerH - 8}" x2="${cardW - padX}" y2="${headerH - 8}" stroke="${tokens.border}" stroke-width="1" />
  <g transform="translate(${padX}, ${headerH})">
    ${innerSvg}
  </g>
  <line x1="${padX}" y1="${cardH - footerH + 4}" x2="${cardW - padX}" y2="${cardH - footerH + 4}" stroke="${tokens.border}" stroke-width="1" stroke-opacity="0.7" />
  <text x="${padX}" y="${cardH - 11}" font-family="${escapeXml(tokens.fontSans)}" font-size="10.5" fill="${tokens.muted}">SchemaBrief Local Analytics</text>
  <text x="${cardW - padX}" y="${cardH - 11}" text-anchor="end" font-family="${escapeXml(tokens.fontMono)}" font-size="10.5" fill="${tokens.muted}">${escapeXml(dateLabel)}</text>
</svg>`;

  return { svg, width: cardW, height: cardH };
}

function loadSvgAsImage(svgString: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function renderSvgToPngBlob(
  svgString: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Blob> {
  const img = await loadSvgAsImage(svgString);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode PNG image.'));
      },
      'image/png',
      1,
    );
  });
}

export function exportVisualCardSvg(
  container: HTMLDivElement | null,
  title: string,
  subtitle?: string,
  filterSummary?: string,
): boolean {
  const built = buildPresentableChartSvg(container, title, subtitle, filterSummary);
  if (!built) return false;
  const blob = new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, `${safeFileSlug(title)}.svg`);
  return true;
}

export async function exportVisualCardPng(
  container: HTMLDivElement | null,
  title: string,
  subtitle?: string,
  filterSummary?: string,
): Promise<boolean> {
  const built = buildPresentableChartSvg(container, title, subtitle, filterSummary);
  if (!built) return false;
  const pngBlob = await renderSvgToPngBlob(built.svg, built.width, built.height, 2);
  triggerBlobDownload(pngBlob, `${safeFileSlug(title)}.png`);
  return true;
}

export async function copyVisualCardPngToClipboard(
  container: HTMLDivElement | null,
  title: string,
  subtitle?: string,
  filterSummary?: string,
): Promise<boolean> {
  const built = buildPresentableChartSvg(container, title, subtitle, filterSummary);
  if (!built) return false;
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return false;
  }
  const pngBlob = await renderSvgToPngBlob(built.svg, built.width, built.height, 2);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
  return true;
}

/**
 * Draws rounded rectangle path on Canvas 2D cleanly across all browsers.
 */
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Composites an entire executive dashboard board (Header + KPI Strip + All Visual Cards)
 * onto a crisp 2x Hi-DPI PNG image ready for slide decks, email, or docs.
 */
export async function exportWholeDashboardPng(params: {
  tableName: string;
  filterSummary?: string;
  kpis: DashboardExportKpi[];
  items: DashboardExportItem[];
}): Promise<boolean> {
  const { tableName, filterSummary, kpis, items } = params;
  const tokens = readThemeTokens();

  const boardW = 1480;
  const pad = 44;
  const gap = 24;
  const innerW = boardW - pad * 2;
  const headerH = filterSummary ? 96 : 78;
  const kpiH = kpis.length > 0 ? 104 : 0;

  // Prepare rendered images for all available chart SVGs
  interface RenderedCard {
    item: DashboardExportItem;
    img: HTMLImageElement | null;
    naturalW: number;
    naturalH: number;
    fullRow: boolean;
  }

  const rendered: RenderedCard[] = [];
  for (const item of items) {
    const extracted = extractCleanChartSvg(item.containerEl, tokens);
    let img: HTMLImageElement | null = null;
    if (extracted) {
      try {
        img = await loadSvgAsImage(extracted.svgMarkup);
      } catch {
        img = null;
      }
    }
    rendered.push({
      item,
      img,
      naturalW: extracted?.width || 640,
      naturalH: extracted?.height || 300,
      fullRow: item.colSpan >= 8 || items.length === 1,
    });
  }

  // Compute clean 2-column executive rows
  interface BoardRow {
    cards: Array<RenderedCard & { drawW: number; drawH: number }>;
    rowH: number;
  }
  const rows: BoardRow[] = [];
  let pendingHalf: RenderedCard | null = null;

  const computeCardHeight = (card: RenderedCard, targetCardW: number) => {
    const plotW = targetCardW - 44;
    const aspect = card.naturalH / Math.max(1, card.naturalW);
    const plotH = Math.max(240, Math.min(440, Math.round(plotW * aspect)));
    return 76 + plotH + 20;
  };

  for (const card of rendered) {
    if (card.fullRow) {
      if (pendingHalf) {
        const w = innerW;
        const h = computeCardHeight(pendingHalf, w);
        rows.push({ cards: [{ ...pendingHalf, drawW: w, drawH: h }], rowH: h });
        pendingHalf = null;
      }
      const h = computeCardHeight(card, innerW);
      rows.push({ cards: [{ ...card, drawW: innerW, drawH: h }], rowH: h });
    } else if (!pendingHalf) {
      pendingHalf = card;
    } else {
      const halfW = (innerW - gap) / 2;
      const h1 = computeCardHeight(pendingHalf, halfW);
      const h2 = computeCardHeight(card, halfW);
      const rowH = Math.max(h1, h2);
      rows.push({
        cards: [
          { ...pendingHalf, drawW: halfW, drawH: rowH },
          { ...card, drawW: halfW, drawH: rowH },
        ],
        rowH,
      });
      pendingHalf = null;
    }
  }
  if (pendingHalf) {
    const h = computeCardHeight(pendingHalf, innerW);
    rows.push({ cards: [{ ...pendingHalf, drawW: innerW, drawH: h }], rowH: h });
  }

  const chartsTotalH =
    rows.reduce((sum, r) => sum + r.rowH, 0) + Math.max(0, rows.length - 1) * gap;
  const footerH = 44;
  const boardH =
    pad +
    headerH +
    (kpiH > 0 ? kpiH + gap : 0) +
    (chartsTotalH > 0 ? chartsTotalH + gap : 0) +
    footerH +
    pad * 0.5;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(boardW * scale);
  canvas.height = Math.round(boardH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  ctx.scale(scale, scale);

  // Page Background
  ctx.fillStyle = tokens.bg;
  ctx.fillRect(0, 0, boardW, boardH);

  const dateStr = new Date().toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Top Header
  let cursorY = pad;
  ctx.fillStyle = tokens.fg;
  ctx.font = `700 24px ${tokens.fontSans}`;
  ctx.fillText(`${tableName} — Analytics Dashboard`, pad, cursorY + 26);

  ctx.fillStyle = tokens.muted;
  ctx.font = `500 13px ${tokens.fontMono}`;
  ctx.fillText(
    `${items.length} visual${items.length === 1 ? '' : 's'} · Exported ${dateStr}`,
    pad,
    cursorY + 50,
  );

  if (filterSummary) {
    ctx.fillStyle = tokens.accentText;
    ctx.font = `600 12.5px ${tokens.fontSans}`;
    ctx.fillText(`Active filters: ${filterSummary}`, pad, cursorY + 72);
  }

  // Divider below header
  ctx.strokeStyle = tokens.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, cursorY + headerH - 12);
  ctx.lineTo(boardW - pad, cursorY + headerH - 12);
  ctx.stroke();

  cursorY += headerH;

  // KPI Strip
  if (kpis.length > 0) {
    const kpiW = (innerW - gap * (kpis.length - 1)) / kpis.length;
    kpis.forEach((k, idx) => {
      const kx = pad + idx * (kpiW + gap);
      drawRoundedRect(ctx, kx, cursorY, kpiW, kpiH, 12);
      ctx.fillStyle = tokens.surface;
      ctx.fill();
      ctx.strokeStyle = tokens.border;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = tokens.muted;
      ctx.font = `500 12px ${tokens.fontSans}`;
      ctx.fillText(k.label, kx + 18, cursorY + 26);

      ctx.fillStyle = tokens.fg;
      ctx.font = `700 26px ${tokens.fontMono}`;
      ctx.fillText(k.value, kx + 18, cursorY + 62);

      ctx.fillStyle = tokens.muted;
      ctx.font = `400 11.5px ${tokens.fontMono}`;
      ctx.fillText(k.sublabel, kx + 18, cursorY + 84);
    });
    cursorY += kpiH + gap;
  }

  // Chart Cards Grid
  for (const row of rows) {
    let cursorX = pad;
    for (const card of row.cards) {
      drawRoundedRect(ctx, cursorX, cursorY, card.drawW, card.drawH, 14);
      ctx.fillStyle = tokens.surface;
      ctx.fill();
      ctx.strokeStyle = tokens.border;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Card Title & Subtitle
      ctx.fillStyle = tokens.fg;
      ctx.font = `700 15.5px ${tokens.fontSans}`;
      ctx.fillText(card.item.title.slice(0, 72), cursorX + 22, cursorY + 30);

      ctx.fillStyle = tokens.muted;
      ctx.font = `400 11.5px ${tokens.fontMono}`;
      ctx.fillText(card.item.subtitle.slice(0, 88), cursorX + 22, cursorY + 50);

      ctx.strokeStyle = tokens.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cursorX + 22, cursorY + 64);
      ctx.lineTo(cursorX + card.drawW - 22, cursorY + 64);
      ctx.stroke();

      // Draw Chart Image cleanly scaled inside plot area
      const availW = card.drawW - 44;
      const availH = card.drawH - 92;
      if (card.img) {
        const scaleRatio = Math.min(availW / card.naturalW, availH / card.naturalH);
        const w = card.naturalW * scaleRatio;
        const h = card.naturalH * scaleRatio;
        const dx = cursorX + 22 + (availW - w) / 2;
        const dy = cursorY + 74 + (availH - h) / 2;
        ctx.drawImage(card.img, dx, dy, w, h);
      } else {
        ctx.fillStyle = tokens.muted;
        ctx.font = `500 13px ${tokens.fontSans}`;
        ctx.fillText('Chart view not active (switch to Chart mode to render)', cursorX + 24, cursorY + 120);
      }

      cursorX += card.drawW + gap;
    }
    cursorY += row.rowH + gap;
  }

  // Footer
  ctx.fillStyle = tokens.muted;
  ctx.font = `500 11.5px ${tokens.fontSans}`;
  ctx.fillText('Generated locally in browser with DuckDB-Wasm · SchemaBrief', pad, boardH - 18);

  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode dashboard PNG.'));
      },
      'image/png',
      1,
    );
  });

  triggerBlobDownload(pngBlob, `${safeFileSlug(tableName)}_dashboard.png`);
  return true;
}

/**
 * Generates a clean, self-contained, print-ready HTML executive report with inline vector SVGs
 * and summary data tables for every visual on the dashboard.
 */
export function buildWholeDashboardHtmlReport(params: {
  tableName: string;
  filterSummary?: string;
  kpis: DashboardExportKpi[];
  items: DashboardExportItem[];
}): string {
  const { tableName, filterSummary, kpis, items } = params;
  const tokens = readThemeTokens();
  const dateStr = new Date().toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const kpiHtml = kpis
    .map(
      (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeXml(k.label)}</div>
        <div class="kpi-value">${escapeXml(k.value)}</div>
        <div class="kpi-sub">${escapeXml(k.sublabel)}</div>
      </div>`,
    )
    .join('\n');

  const cardsHtml = items
    .map((item) => {
      const extracted = extractCleanChartSvg(item.containerEl, tokens);
      const spanClass = item.colSpan >= 8 || items.length === 1 ? 'card-full' : 'card-half';
      const rows = item.payload.result.rows.slice(0, 10);
      const cols = item.payload.result.columns;

      const tableHtml =
        rows.length > 0
          ? `<details class="data-details">
              <summary>View summary table (${item.payload.result.rows.length} rows)</summary>
              <table>
                <thead><tr>${cols.map((c) => `<th>${escapeXml(c)}</th>`).join('')}</tr></thead>
                <tbody>
                  ${rows
                    .map(
                      (r) =>
                        `<tr>${cols
                          .map((c) => {
                            const v = r[c];
                            const formatted =
                              typeof v === 'number'
                                ? formatCompactMetric(v, {
                                    isCurrency: item.payload.isCurrency,
                                    isPercent: item.payload.isPercent,
                                  })
                                : String(v ?? '—');
                            return `<td class="${typeof v === 'number' ? 'num' : ''}">${escapeXml(formatted)}</td>`;
                          })
                          .join('')}</tr>`,
                    )
                    .join('')}
                </tbody>
              </table>
            </details>`
          : '';

      return `
      <section class="chart-card ${spanClass}">
        <div class="card-head">
          <h2>${escapeXml(item.title)}</h2>
          <div class="card-sub">${escapeXml(item.subtitle)}</div>
        </div>
        <div class="card-plot">
          ${
            extracted
              ? extracted.svgMarkup.replace(/^<\?xml[^>]*\?>\s*/i, '')
              : '<div class="empty-plot">Switch card to Chart view before exporting to embed graphic.</div>'
          }
        </div>
        ${tableHtml}
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXml(tableName)} — SchemaBrief Dashboard Report</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 36px 28px;
      background: ${tokens.bg};
      color: ${tokens.fg};
      font-family: ${tokens.fontSans};
      line-height: 1.5;
    }
    .report-wrap {
      max-width: 1320px;
      margin: 0 auto;
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 20px;
      border-bottom: 1px solid ${tokens.border};
      margin-bottom: 24px;
    }
    .report-header h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .report-meta {
      margin-top: 6px;
      font-size: 12.5px;
      color: ${tokens.muted};
      font-family: ${tokens.fontMono};
    }
    .filter-note {
      margin-top: 6px;
      font-size: 12.5px;
      color: ${tokens.accentText};
      font-weight: 600;
    }
    .print-btn {
      padding: 9px 16px;
      border-radius: 8px;
      border: 1px solid ${tokens.borderStrong};
      background: ${tokens.accent};
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .kpi-card {
      background: ${tokens.surface};
      border: 1px solid ${tokens.border};
      border-radius: 12px;
      padding: 16px 18px;
    }
    .kpi-label {
      font-size: 12px;
      color: ${tokens.muted};
      font-weight: 500;
    }
    .kpi-value {
      margin-top: 4px;
      font-size: 24px;
      font-weight: 700;
      font-family: ${tokens.fontMono};
      font-variant-numeric: tabular-nums;
    }
    .kpi-sub {
      margin-top: 2px;
      font-size: 11px;
      color: ${tokens.muted};
      font-family: ${tokens.fontMono};
    }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 20px;
    }
    .chart-card {
      background: ${tokens.surface};
      border: 1px solid ${tokens.border};
      border-radius: 14px;
      padding: 18px 20px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .card-half { grid-column: span 6; }
    .card-full { grid-column: span 12; }
    .card-head {
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 1px solid ${tokens.border};
    }
    .card-head h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
    }
    .card-sub {
      margin-top: 3px;
      font-size: 11.5px;
      color: ${tokens.muted};
      font-family: ${tokens.fontMono};
    }
    .card-plot svg {
      width: 100%;
      height: auto;
      display: block;
    }
    .data-details {
      margin-top: 14px;
      border-top: 1px solid ${tokens.border};
      padding-top: 10px;
      font-size: 12px;
    }
    .data-details summary {
      cursor: pointer;
      color: ${tokens.muted};
      font-weight: 500;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 12px;
    }
    th, td {
      text-align: left;
      padding: 6px 10px;
      border-bottom: 1px solid ${tokens.border};
    }
    th {
      font-weight: 600;
      background: ${tokens.surfaceAlt};
    }
    td.num {
      font-family: ${tokens.fontMono};
      font-variant-numeric: tabular-nums;
    }
    .report-footer {
      margin-top: 28px;
      padding-top: 14px;
      border-top: 1px solid ${tokens.border};
      font-size: 11.5px;
      color: ${tokens.muted};
      display: flex;
      justify-content: space-between;
    }
    @media (max-width: 900px) {
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .card-half { grid-column: span 12; }
    }
    @media print {
      body { padding: 12px; }
      .print-btn { display: none; }
      .chart-card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="report-wrap">
    <header class="report-header">
      <div>
        <h1>${escapeXml(tableName)} — Analytics Dashboard</h1>
        <div class="report-meta">${items.length} visual${items.length === 1 ? '' : 's'} · Generated ${escapeXml(dateStr)}</div>
        ${filterSummary ? `<div class="filter-note">Active filters: ${escapeXml(filterSummary)}</div>` : ''}
      </div>
      <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </header>

    ${kpis.length > 0 ? `<section class="kpi-grid">${kpiHtml}</section>` : ''}
    <main class="cards-grid">${cardsHtml}</main>

    <footer class="report-footer">
      <span>SchemaBrief · 100% browser-local DuckDB-Wasm analytics</span>
      <span>${escapeXml(dateStr)}</span>
    </footer>
  </div>
</body>
</html>`;
}

export function exportWholeDashboardHtml(params: {
  tableName: string;
  filterSummary?: string;
  kpis: DashboardExportKpi[];
  items: DashboardExportItem[];
}): boolean {
  const html = buildWholeDashboardHtmlReport(params);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${safeFileSlug(params.tableName)}_dashboard_report.html`);
  return true;
}

/**
 * Triggers native browser Print / Save-as-PDF dialog using a hidden iframe
 * (never uses window.open so it works reliably inside sandboxed iframes).
 */
export function printWholeDashboardReport(params: {
  tableName: string;
  filterSummary?: string;
  kpis: DashboardExportKpi[];
  items: DashboardExportItem[];
}): boolean {
  const html = buildWholeDashboardHtmlReport(params);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 250);

  return true;
}
