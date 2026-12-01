// A product page's grid: its parts, its size, and (step 10) a first page packed from the parts picked. Pure: server, tests.
export const CORE = ['over', 'uses', 'health', 'proj', 'rules', 'hist'];
export const MODULES = [...CORE, 'exams', 'req', 'code', 'mach', 'keys', 'pipe', 'gal', 'rec'];
export const COLS = 12;
export const ROWS = 7;
type Tile = { m: string; x: number; y: number; w: number; h: number };
/** The parts of every page (the core ones always), packed on the grid in this order, three across. */
export function packLayout(picked: string[]): Tile[] {
  const ms = [...CORE, ...MODULES.filter((m) => !CORE.includes(m) && picked.includes(m))], rows = Math.ceil(ms.length / 3);
  const tall = (r: number) => Math.floor(ROWS / rows) + (r < ROWS % rows ? 1 : 0), top = (r: number) => Array.from({ length: r }, (_, k) => tall(k)).reduce((a, b) => a + b, 0); // the spare height goes to the top rows
  return ms.map((m, i) => { const r = Math.floor(i / 3), w = COLS / (r === rows - 1 ? ms.length - r * 3 : 3); return { m, x: (i % 3) * w, y: top(r), w, h: tall(r) }; });
}
