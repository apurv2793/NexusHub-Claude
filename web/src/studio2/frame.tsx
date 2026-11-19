import type { ReactNode } from 'react';
import { useFrame } from './frameCtx';



/** A page's top bar, in the mockups' markup: title and view chips on the left, ? Guide on the right. */
export function Top({ children }: { children: ReactNode }) {
  const g = useFrame();
  return (
    <div className="top">
      {children}
      <button className="chip" data-guide="guide" disabled={!g.has} onClick={g.open}
        style={{ marginLeft: 'auto', borderColor: 'var(--mg)', color: '#ff9cf7' }}>? Guide</button>
    </div>
  );
}

/** Whatever has not been built yet says so, in place, instead of pretending (owner rule: never fake). */
export const NotBuilt = ({ what }: { what: string }) => <span className="tag" title="Not built yet">not built yet: {what}</span>;
