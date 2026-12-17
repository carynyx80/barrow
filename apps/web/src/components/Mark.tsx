// Squawk mark: a rounded-square squawk box with a dot grille and one lit dot. No text.
export function Mark({ size = 28, lit = true, className }: { size?: number; lit?: boolean; className?: string }) {
  const dots: React.ReactNode[] = [];
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const on = lit && r === 1 && c === 2;
      dots.push(<circle key={`${r}${c}`} cx={9 + c * 4.67} cy={9 + r * 4.67} r={on ? 1.9 : 1.35} fill={on ? "var(--pink)" : "currentColor"} opacity={on ? 1 : 0.55} className={on ? "mark-lit" : undefined} />);
    }
  return (
    <svg className={className} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect x="2.5" y="2.5" width="27" height="27" rx="8" fill="none" stroke="currentColor" strokeWidth="1.8" />
      {dots}
    </svg>
  );
}

// Dot-matrix speaker grille, used as a decorative texture.
export function Grille({ cols = 18, rows = 6, gap = 10, r = 1.6, className, lit = [] as number[] }: { cols?: number; rows?: number; gap?: number; r?: number; className?: string; lit?: number[] }) {
  const w = cols * gap, h = rows * gap;
  const out: React.ReactNode[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const on = lit.includes(i);
      out.push(<circle key={i} cx={gap / 2 + x * gap} cy={gap / 2 + y * gap} r={on ? r * 1.25 : r} fill={on ? "var(--pink)" : "currentColor"} opacity={on ? 1 : 0.28} />);
    }
  return <svg className={className} viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">{out}</svg>;
}
