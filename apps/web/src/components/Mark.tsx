// Squawk mark: a squawk box seen face-on. Square cabinet, 4×4 speaker grille, one lit dot when on air.
export function Mark({ size = 28, lit = false, className }: { size?: number; lit?: boolean; className?: string }) {
  const dots: React.ReactNode[] = [];
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const on = lit && r === 1 && c === 2;
      dots.push(<rect key={`${r}${c}`} x={8.1 + c * 4.6} y={8.1 + r * 4.6} width={on ? 2.6 : 2} height={on ? 2.6 : 2} fill={on ? "var(--pink)" : "currentColor"} opacity={on ? 1 : 0.7} className={on ? "mark-lit" : undefined} />);
    }
  return (
    <svg className={className} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect x="2.75" y="2.75" width="26.5" height="26.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2.75 25.5h26.5" stroke="currentColor" strokeWidth="1" opacity=".5" />
      {dots}
    </svg>
  );
}

// Dot-matrix speaker grille. Used as texture in exactly two places: the live slot and dead air.
export function Grille({ cols = 18, rows = 6, gap = 10, r = 1.4, className, lit = [] as number[] }: { cols?: number; rows?: number; gap?: number; r?: number; className?: string; lit?: number[] }) {
  const w = cols * gap, h = rows * gap;
  const out: React.ReactNode[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const on = lit.includes(i);
      out.push(<circle key={i} cx={gap / 2 + x * gap} cy={gap / 2 + y * gap} r={on ? r * 1.3 : r} fill={on ? "var(--pink)" : "currentColor"} opacity={on ? 1 : 0.22} />);
    }
  return <svg className={className} viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true" preserveAspectRatio="xMinYMin slice">{out}</svg>;
}
