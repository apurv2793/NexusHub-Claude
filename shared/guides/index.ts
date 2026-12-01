import type { Guide, GuideStep } from './types.ts';
import { homeGuide } from './home.ts';
import { workspaceGuide } from './workspace.ts';
import { productsGuide } from './products.ts';
import { toolbeltGuide } from './toolbelt.ts';
import { modelsGuide } from './models.ts';
import { machinesGuide } from './machines.ts';
import { recipesGuide } from './recipes.ts';
import { settingsGuide } from './settings.ts';

export type { Guide, GuideStep, Thread } from './types.ts';
/** Every page's guide, in rail order (Settings › Guides lists them). */
export const GUIDE_LIST: Guide[] = [homeGuide, workspaceGuide, productsGuide, toolbeltGuide, modelsGuide, machinesGuide, recipesGuide, settingsGuide];
export const GUIDES: Record<string, Guide> = Object.fromEntries(GUIDE_LIST.map((g) => [g.page, g]));
/** The guide for the page at this address, or null (the ? Guide and ✦ Show me buttons are then off). */
export const guideFor = (path: string): Guide | null =>
  GUIDE_LIST.find((g) => (g.path === '/' ? path === '/' : path === g.path || path.startsWith(`${g.path}/`))) ?? null;
/** Where a step happens: its own address, else its guide's. */
export const stepPath = (g: Guide, s: GuideStep) => s.path ?? g.path;
