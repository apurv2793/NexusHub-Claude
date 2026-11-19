import type { Guide } from './types';
import { modelsGuide } from './guides/models';
import { machinesGuide } from './guides/machines';
import { recipesGuide } from './guides/recipes';
import { settingsGuide } from './guides/settings';

const BY_PREFIX: [string, Guide][] = [['/models', modelsGuide], ['/machines', machinesGuide], ['/recipes', recipesGuide], ['/settings', settingsGuide]];
/** The guide for the page at this path, or null (the ? Guide button is then disabled). */
export const guideFor = (path: string): Guide | null => BY_PREFIX.find(([p]) => path.startsWith(p))?.[1] ?? null;
