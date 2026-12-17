// Centered VU meter: value in [-1, 1]. Negative lights left (short side), positive lights right (long side).
export function VuMeter({ value, bars = 15, label, unknown = false }: { value: number; bars?: number; label?: string; unknown?: boolean }) {
  const half = Math.floor(bars / 2);
  const v = Math.max(-1, Math.min(1, value));
  const lit = Math.round(Math.abs(v) * half);
  return (
    <div className={`vu ${unknown ? "vu-unknown" : ""}`} role="meter" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={unknown ? undefined : v} aria-label={label}>
      {Array.from({ length: bars }, (_, i) => {
        const d = i - half;
        const on = !unknown && d !== 0 && Math.sign(d) === Math.sign(v) && Math.abs(d) <= lit;
        const hot = Math.abs(d) > half * 0.7;
        return <i key={i} className={`${d === 0 ? "c" : ""} ${on ? (d < 0 ? "on s" : "on l") : ""} ${on && hot ? "hot" : ""}`} />;
      })}
    </div>
  );
}
