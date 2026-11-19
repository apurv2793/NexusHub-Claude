import type { Guide } from './types';
import { modelsGuide } from './guides/models';
import { machinesGuide } from './guides/machines';
import { recipesGuide } from './guides/recipes';
import { settingsGuide } from './guides/settings';
import { productsGuide } from './guides/products';
import { homeGuide } from './guides/home';
import { workspaceGuide } from './guides/workspace';

/** Every page's guide by page name (Settings › Guides lists them). */
export const GUIDES: Record<string, Guide> = { home: homeGuide, models: modelsGuide, machines: machinesGuide, recipes: recipesGuide, settings: settingsGuide, products: productsGuide, workspace: workspaceGuide };
const BY_PREFIX: [string, Guide][] = [['/', homeGuide], ['/models', modelsGuide], ['/machines', machinesGuide], ['/recipes', recipesGuide], ['/settings', settingsGuide], ['/products', productsGuide], ['/chats', workspaceGuide]];
/** The guide for the page at this path, or null (the ? Guide button is then disabled). */
export const guideFor = (path: string): Guide | null => BY_PREFIX.find(([p]) => (p === '/' ? path === '/' : path.startsWith(p)))?.[1] ?? null;
