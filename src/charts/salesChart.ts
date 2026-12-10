import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { formatNaira } from '../domain/money.js';

const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
];
const FONT_BOLD_CANDIDATES = FONT_CANDIDATES.map((p) => p.replace('DejaVuSans.ttf', 'DejaVuSans-Bold.ttf'));

let fontFamily = 'sans-serif';
let fontsLoaded = false;
function ensureFonts(): void {
  if (fontsLoaded) return;
  fontsLoaded = true;
  const regular = FONT_CANDIDATES.find((p) => existsSync(p));
  const bold = FONT_BOLD_CANDIDATES.find((p) => existsSync(p));
  if (regular) {
    GlobalFonts.registerFromPath(regular, 'CashaSans');
    if (bold) GlobalFonts.registerFromPath(bold, 'CashaSans');
    fontFamily = 'CashaSans';
  }
}

const COLORS = {
  bg: '#FFFFFF',
  ink: '#1F2937',
  muted: '#6B7280',
  grid: '#E5E7EB',
  paid: '#16A34A',
  credit: '#F59E0B',
  owed: '#DC2626',
};

/** Short naira label for axes: ₦85k, ₦1.2m. */
function shortNaira(kobo: number): string {
  const naira = kobo / 100;
  if (naira >= 1_000_000) return `₦${(naira / 1_000_000).toFixed(naira % 1_000_000 ? 1 : 0)}m`;
  if (naira >= 1_000) return `₦${(naira / 1_000).toFixed(naira % 1_000 ? 1 : 0)}k`;
  return `₦${naira}`;
}

function niceMax(v: number): number {
  if (v <= 0) return 100_00;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * mag >= v) return step * mag;
  return 10 * mag;
}

export interface SummaryChartInput {
  title: string;
  subtitle: string;
  paidKobo: number;
  creditKobo: number;
  owedKobo: number;
  labels: { paid: string; credit: string; owed: string };
}

/** Three horizontal bars: paid, credit and still owed. Used for "today". */
export function renderSummaryChart(input: SummaryChartInput): Buffer {
  ensureFonts();
  const W = 900;
  const H = 520;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  header(ctx, input.title, input.subtitle);

  const rows = [
    { label: input.labels.paid, value: input.paidKobo, color: COLORS.paid },
    { label: input.labels.credit, value: input.creditKobo, color: COLORS.credit },
    { label: input.labels.owed, value: input.owedKobo, color: COLORS.owed },
  ];
  const max = niceMax(Math.max(...rows.map((r) => r.value)));
  const left = 220;
  const right = W - 60;
  const top = 150;
  const rowH = 100;
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    ctx.fillStyle = COLORS.ink;
    ctx.font = `22px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(r.label, 40, y + 28);
    ctx.fillStyle = COLORS.grid;
    roundRect(ctx, left, y + 8, right - left, 40, 8);
    const w = Math.max(r.value > 0 ? 8 : 0, ((right - left) * r.value) / max);
    ctx.fillStyle = r.color;
    if (w > 0) roundRect(ctx, left, y + 8, w, 40, 8);
    ctx.font = `bold 22px ${fontFamily}`;
    const text = formatNaira(r.value);
    const tw = ctx.measureText(text).width;
    const inside = w > tw + 30;
    ctx.fillStyle = inside ? '#FFFFFF' : COLORS.ink;
    ctx.fillText(text, inside ? left + w - tw - 14 : left + w + 12, y + 28);
  });
  footer(ctx, W, H);
  return canvas.toBuffer('image/png');
}

export interface DailyChartInput {
  title: string;
  subtitle: string;
  days: { label: string; paidKobo: number; creditKobo: number }[];
  labels: { paid: string; credit: string };
}

/** Stacked daily bars (paid + credit). Used for "this week" and "this month". */
export function renderDailyChart(input: DailyChartInput): Buffer {
  ensureFonts();
  const W = 900;
  const H = 560;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  header(ctx, input.title, input.subtitle);

  const left = 100;
  const right = W - 40;
  const top = 150;
  const bottom = H - 90;
  const max = niceMax(Math.max(...input.days.map((d) => d.paidKobo + d.creditKobo), 0));

  ctx.font = `16px ${fontFamily}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const y = bottom - ((bottom - top) * i) / 4;
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(shortNaira((max * i) / 4), left - 10, y);
  }

  const n = Math.max(input.days.length, 1);
  const slot = (right - left) / n;
  const barW = Math.min(64, slot * 0.6);
  input.days.forEach((d, i) => {
    const x = left + slot * i + (slot - barW) / 2;
    const hPaid = ((bottom - top) * d.paidKobo) / max;
    const hCredit = ((bottom - top) * d.creditKobo) / max;
    ctx.fillStyle = COLORS.paid;
    if (hPaid > 0) ctx.fillRect(x, bottom - hPaid, barW, hPaid);
    ctx.fillStyle = COLORS.credit;
    if (hCredit > 0) ctx.fillRect(x, bottom - hPaid - hCredit, barW, hCredit);
    ctx.fillStyle = COLORS.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `${n > 10 ? 12 : 16}px ${fontFamily}`;
    if (n <= 10 || i % 3 === 0) ctx.fillText(d.label, x + barW / 2, bottom + 10);
  });

  // Legend
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `18px ${fontFamily}`;
  let lx = left;
  for (const [label, color] of [
    [input.labels.paid, COLORS.paid],
    [input.labels.credit, COLORS.credit],
  ] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(lx, H - 44, 18, 18);
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(label, lx + 26, H - 35);
    lx += ctx.measureText(label).width + 70;
  }
  footer(ctx, W, H);
  return canvas.toBuffer('image/png');
}

type Ctx = ReturnType<ReturnType<typeof createCanvas>['getContext']>;

function header(ctx: Ctx, title: string, subtitle: string): void {
  ctx.fillStyle = COLORS.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `bold 32px ${fontFamily}`;
  ctx.fillText(title, 40, 64);
  ctx.fillStyle = COLORS.muted;
  ctx.font = `20px ${fontFamily}`;
  ctx.fillText(subtitle, 40, 100);
}

function footer(ctx: Ctx, W: number, H: number): void {
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `16px ${fontFamily}`;
  ctx.fillText('Casha · no credit, no goods', W - 30, H - 16);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
  ctx.fill();
}
