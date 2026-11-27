import { createContext, useContext } from 'react';

/** Opens the page's "? Guide" (StudioV2App owns the player). */
/** Phase 10 (FG-1): the runs stopped for the owner, from /api/v1/needs (the same items as Home's "Stopping a run"). */
export type Stopping = Array<{ key: string; title: string; why?: string; link: string }>;
export const GuideCtx = createContext<{ open: () => void; has: boolean; sit: boolean; stopping: Stopping }>({ open: () => {}, has: false, sit: false, stopping: [] });
export const useFrame = () => useContext(GuideCtx);
