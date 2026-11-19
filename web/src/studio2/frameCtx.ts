import { createContext, useContext } from 'react';

/** Opens the page's "? Guide" (StudioV2App owns the player). */
export const GuideCtx = createContext<{ open: () => void; has: boolean; sit: boolean }>({ open: () => {}, has: false, sit: false });
export const useFrame = () => useContext(GuideCtx);
