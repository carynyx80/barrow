"use client";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export interface ToastMsg { id: number; tone?: "fill" | "ok" | "bad" | "info"; code: string; title: ReactNode; lines?: [ReactNode, ReactNode][]; foot?: ReactNode }
interface ToastApi { push(t: Omit<ToastMsg, "id">): void }
const Ctx = createContext<ToastApi>({ push: () => {} });

/** Fill slips: a printed ticket that appears at the bottom corner, holds for seven seconds and goes. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<ToastMsg[]>([]);
  const n = useRef(0);
  const drop = useCallback((id: number) => setList((l) => l.filter((x) => x.id !== id)), []);
  const push = useCallback((t: Omit<ToastMsg, "id">) => {
    const id = ++n.current;
    setList((l) => [...l.slice(-2), { ...t, id }]);
    setTimeout(() => drop(id), 7000);
  }, [drop]);
  const api = useMemo(() => ({ push }), [push]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="slips" role="status" aria-live="polite">
        {list.map((t) => (
            <div key={t.id} className={`slipt slipt-${t.tone ?? "info"}`}>
              <div className="slipt-h mono"><span>{t.code}</span><button onClick={() => drop(t.id)} aria-label="Dismiss">×</button></div>
              <b className="slipt-t">{t.title}</b>
              {t.lines && <dl className="slipt-dl mono">{t.lines.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
              {t.foot && <p className="slipt-f mono">{t.foot}</p>}
            </div>
          ))}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
