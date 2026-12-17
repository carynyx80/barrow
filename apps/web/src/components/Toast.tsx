"use client";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";

export interface ToastMsg { id: number; tone?: "fill" | "ok" | "bad" | "info"; code: string; title: ReactNode; lines?: [ReactNode, ReactNode][]; foot?: ReactNode }
interface ToastApi { push(t: Omit<ToastMsg, "id">): void }
const Ctx = createContext<ToastApi>({ push: () => {} });

/** Fill slips: a printed ticket that tears in from the bottom edge, holds, and drops away. */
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
        <AnimatePresence initial={false}>
          {list.map((t) => (
            <motion.div key={t.id} className={`slipt slipt-${t.tone ?? "info"}`} layout
              initial={{ opacity: 0, y: 24, clipPath: "inset(100% 0 0 0)" }} animate={{ opacity: 1, y: 0, clipPath: "inset(0% 0 0 0)" }}
              exit={{ opacity: 0, y: 12, transition: { duration: 0.18 } }} transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}>
              <div className="slipt-h mono"><span>{t.code}</span><button onClick={() => drop(t.id)} aria-label="Dismiss">×</button></div>
              <b className="slipt-t">{t.title}</b>
              {t.lines && <dl className="slipt-dl mono">{t.lines.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
              {t.foot && <p className="slipt-f mono">{t.foot}</p>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
