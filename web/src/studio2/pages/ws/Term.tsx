import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { cli } from '../../api/workspace';

// Piece 3: a live terminal in a chat tile (spec: "Every tool window is a live terminal"). Output arrives on the
// server's stream; every key you press goes to it. NexusHub itself only types into it, it never presses Enter.
export function Term({ id, height = 260, focus = false }: { id: string; height?: number; focus?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current) return;
    const t = new Terminal({ fontFamily: '"JetBrains Mono", monospace', fontSize: 12, cursorBlink: true, theme: { background: '#020608', foreground: '#cceeee', cursor: '#ffd15a' } });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(el.current);
    const size = () => { try { fit.fit(); cli.resize(id, t.cols, t.rows).catch(() => {}); } catch { /* hidden */ } };
    size();
    if (focus) t.focus(); // Run console: the tab that needs you takes the keys
    const es = new EventSource(cli.streamUrl(id), { withCredentials: true });
    es.onmessage = (e) => t.write(Uint8Array.from(atob(e.data), (c) => c.charCodeAt(0)));
    es.addEventListener('end', () => { t.write('\r\n\x1b[33m[this terminal has ended]\x1b[0m\r\n'); es.close(); });
    const keys = t.onData((d) => { cli.keys(id, d).catch(() => {}); });
    const ro = new ResizeObserver(size);
    ro.observe(el.current);
    return () => { keys.dispose(); es.close(); ro.disconnect(); t.dispose(); };
  }, [id, focus]);
  return <div ref={el} data-guide="ch-term" style={{ height, width: '100%', background: '#020608', border: '1px solid #ffd15a', padding: 4 }} />;
}
