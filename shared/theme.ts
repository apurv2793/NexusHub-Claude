// Phase 11 (ST-3 C, VS-1, owner 26 Nov): themes. A theme maps every colour of the approved design to a new one, so
// the pages need no per-theme stylesheets: Holo is the design as approved; Studio is a calmer dark; Daylight and Paper are
// light. "Customise…" starts from a made theme (hue shift, contrast). Tool colours never change. A theme whose text is
// hard to read is refused. Pure: server, page, tests.
export type ThemeSpec = { base: 'holo' | 'studio' | 'daylight' | 'paper'; hue?: number; contrast?: number; name?: string };
export const THEMES: Record<ThemeSpec['base'], { label: string; about: string; spec: ThemeSpec }> = {
  holo: { label: 'Holo', about: 'the approved neon-on-black design', spec: { base: 'holo' } },
  studio: { label: 'Studio', about: 'dark, calmer colours', spec: { base: 'studio' } },
  daylight: { label: 'Daylight', about: 'light, crisp', spec: { base: 'daylight' } },
  paper: { label: 'Paper', about: 'light, warm, low colour', spec: { base: 'paper' } },
};
/** Claude orange, Qwen gold, Antigravity blue, Kimi teal: the same in every theme (owner, VS-1). */
export const TOOL_COLOURS = ['#ff9a5a', '#ffd15a', '#6fb6ff', '#3fe0d0'];
export const TEXT = '#dffcff', DIM = '#7fa9b2', BG = '#03050a';

type C = { r: number; g: number; b: number; a: number };
export function parse(c: string): C | null {
  const s = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    const h = m[1].length <= 4 ? [...m[1]].map((x) => x + x).join('') : m[1];
    if (h.length !== 6 && h.length !== 8) return null;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
}
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
const fmt = (c: C) => (c.a >= 1 ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}` : `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${+c.a.toFixed(3)})`);
function toHsl({ r, g, b }: C): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255], max = Math.max(x, y, z), min = Math.min(x, y, z), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h: number, s: number, l: number, a: number): C {
  const k = (n: number) => (n + h / 30) % 12, q = s * Math.min(l, 1 - l), f = (n: number) => l - q * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a };
}
const isTool = (c: C) => TOOL_COLOURS.some((t) => { const x = parse(t)!; return x.r === c.r && x.g === c.g && x.b === c.b; });

/** One colour in a theme. Tool colours (and anything unreadable as a colour) come back exactly as given. */
export function mapColour(colour: string, t: ThemeSpec): string {
  const c = parse(colour);
  if (!c || isTool(c)) return colour;
  let [h, s, l] = toHsl(c);
  const light = t.base === 'daylight' || t.base === 'paper';
  if (t.base === 'studio') { if (s > 0.25) s *= 0.55; if (l < 0.12) l += 0.03; }
  if (light) {
    if (l < 0.25) l = 0.96 - l * 0.4; // backgrounds and panels → light
    else if (l > 0.75) l = 0.1 + (1 - l) * 0.4; // text → dark
    else l = s >= 0.35 ? Math.min(l, 0.36) : 1 - l; // accents deepen to read on light; greys flip
    if (t.base === 'paper') { if (s < 0.35) { h = 40; s = Math.min(0.25, s + 0.15); } else s *= 0.6; }
  }
  if (t.hue && s > 0.15) h = (h + t.hue + 360) % 360;
  if (t.contrast && t.contrast !== 1) l = Math.max(0, Math.min(1, 0.5 + (l - 0.5) * t.contrast));
  return t.base === 'holo' && !t.hue && (!t.contrast || t.contrast === 1) ? fmt(c) : fmt(fromHsl(h, s, l, c.a));
}

const lum = (c: C) => { const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
/** WCAG contrast ratio of two opaque colours (1–21). */
export function contrast(a: string, b: string): number {
  const x = lum(parse(a)!), y = lum(parse(b)!);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Text on the page background must reach 4.5 : 1, the dim text 3 : 1. */
export function readability(t: ThemeSpec): { ratio: number; dim: number; ok: boolean } {
  const bg = mapColour(BG, t), ratio = contrast(mapColour(TEXT, t), bg), dim = contrast(mapColour(DIM, t), bg);
  return { ratio, dim, ok: ratio >= 4.5 && dim >= 3 };
}
export const cleanTheme = (v: unknown): ThemeSpec | null => {
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.base !== 'string' || !(o.base in THEMES)) return null;
  const hue = Number(o.hue ?? 0), con = Number(o.contrast ?? 1);
  if (!Number.isFinite(hue) || hue < -180 || hue > 180 || !Number.isFinite(con) || con < 0.2 || con > 1.6) return null;
  return { base: o.base as ThemeSpec['base'], ...(hue ? { hue } : {}), ...(con !== 1 ? { contrast: con } : {}), ...(typeof o.name === 'string' && o.name.trim() ? { name: o.name.trim().slice(0, 40) } : {}) };
};
