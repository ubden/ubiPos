import { useCallback, useEffect, useRef, useState } from 'react';

/** Geri al / yinele. `saved` sunucudaki hâldir; ona geri dönülünce kaydedilecek bir şey kalmaz. */
export interface History<T> { past: T[]; present: T; future: T[]; saved: T; key: string | null }
const LIMIT = 200;
export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], saved: present, key: null });
/** Aynı anahtarla art arda gelen değişiklikler (ad yazmak, okla kaydırmak) tek adımdır. */
export function pushHistory<T>(h: History<T>, next: T, key: string | null = null): History<T> {
  if (next === h.present) return h;
  if (key && key === h.key) return { ...h, present: next, future: [] };
  return { ...h, past: [...h.past, h.present].slice(-LIMIT), present: next, future: [], key };
}
export function undo<T>(h: History<T>): History<T> {
  return h.past.length ? { ...h, past: h.past.slice(0, -1), present: h.past.at(-1) as T, future: [h.present, ...h.future], key: null } : h;
}
export function redo<T>(h: History<T>): History<T> {
  return h.future.length ? { ...h, past: [...h.past, h.present], present: h.future[0] as T, future: h.future.slice(1), key: null } : h;
}
export const markSaved = <T>(h: History<T>, saved: T = h.present): History<T> => ({ ...h, saved, key: null });
export const isDirty = <T>(h: History<T>): boolean => h.present !== h.saved;

/**
 * Kaydet düğmesiyle çalışan ekranların taslakları; her bölge veya düzen ayrı belgedir.
 * Dokunulmamış belge sunucudakini izler, değiştirilen belge kaydedilene kadar burada kalır.
 */
export function useDrafts<T>(id: string, server: Record<string, T>, same: (a: T, b: T) => boolean) {
  const [docs, setDocs] = useState<Record<string, History<T>>>({});
  const latest = useRef({ id, server, same });
  latest.current = { id, server, same };
  useEffect(() => {
    setDocs((d) => {
      const keep = Object.entries(d).filter(([k, h]) => k in server && (isDirty(h) || latest.current.same(h.saved, server[k] as T)));
      return keep.length === Object.keys(d).length ? d : Object.fromEntries(keep);
    });
  }, [server]);
  const edit = useCallback((fn: (h: History<T>) => History<T>, key?: string) => {
    const k = key ?? latest.current.id;
    setDocs((d) => {
      const h = d[k] ?? (k in latest.current.server ? startHistory(latest.current.server[k] as T) : null);
      const next = h ? fn(h) : null;
      return next === null || next === h ? d : { ...d, [k]: next };
    });
  }, []);
  const doc = docs[id];
  return {
    value: doc?.present ?? server[id],
    get: (key: string) => docs[key]?.present ?? server[key],
    canUndo: !!doc?.past.length,
    canRedo: !!doc?.future.length,
    /** Kaydedilmemiş belgeler. */
    dirty: Object.entries(docs).filter(([, h]) => isDirty(h)).map(([key, h]) => ({ id: key, value: h.present })),
    change: useCallback((fn: (v: T) => T, key?: string) => edit((h) => pushHistory(h, fn(h.present), key)), [edit]),
    undo: useCallback(() => edit(undo), [edit]),
    redo: useCallback(() => edit(redo), [edit]),
    saved: useCallback((key: string, value: T) => edit((h) => markSaved(h, value), key), [edit]),
  };
}
