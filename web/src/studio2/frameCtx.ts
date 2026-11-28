import { createContext, useContext } from 'react';

/** Phase 10 (FG-1): the runs stopped for the owner, from /api/v1/needs (the same items as Home's "Stopping a run"). */
export type Stopping = Array<{ key: string; stops: true; at: string | null; title: string; why?: string; link: string }>;
/** Phase 12: what the top bar can open (StudioV2App owns them): the guide list, ✦ Show me, Synapse threads, ⌘/ ask. */
export type HelpMode = 'guide' | 'show' | 'threads' | 'ask';
export const GuideCtx = createContext<{ open: (m?: HelpMode) => void; has: boolean; sit: boolean; stopping: Stopping }>({ open: () => {}, has: false, sit: false, stopping: [] });
export const useFrame = () => useContext(GuideCtx);
