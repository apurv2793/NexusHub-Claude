/** SVG arc gauge for consensus scores. Color follows score semantics. */
export function Gauge({ value, size = 120, label }: { value: number | null; size?: number; label?: string }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const r = (size - 14) / 2;
  const cx = size / 2;
  const cy = size / 2;
  // 240-degree arc, opening at the bottom
  const start = 150;
  const sweep = 240;
  const angle = start + (sweep * v) / 100;
  const polar = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = polar(from);
    const [x2, y2] = polar(to);
    const large = to - from > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
  };
  const color = value == null ? '#3f3f46' : v >= 70 ? '#34d399' : v >= 45 ? '#fbbf24' : '#f87171';
  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size}>
        <path d={arc(start, start + sweep)} fill="none" stroke="hsl(220 18% 15%)" strokeWidth={7} strokeLinecap="round" />
        {value != null && v > 0 && (
          <path d={arc(start, angle)} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" />
        )}
        <text x={cx} y={cy + 2} textAnchor="middle" fill={color} fontSize={size * 0.22} fontWeight={700} fontFamily="ui-monospace, monospace">
          {value == null ? '—' : `${Math.round(v)}%`}
        </text>
      </svg>
      {label && <div className="nx-label -mt-3">{label}</div>}
    </div>
  );
}
