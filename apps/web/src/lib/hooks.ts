import { type MutationFunction, type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { showError } from './toast.ts';

/** Sunucuya giden iş: hata mesajı kendiliğinden gösterilir. */
export function useCommand<V = void, R = unknown>(fn: MutationFunction<R, V>, opts: { onDone?: (r: R, v: V) => void; refresh?: QueryKey[]; onError?: (e: unknown) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      for (const queryKey of opts.refresh ?? []) void qc.invalidateQueries({ queryKey });
      opts.onDone?.(r, v);
    },
    onError: (e) => (opts.onError ? opts.onError(e) : showError(e)),
  });
}

let clock = Date.now();
const ticks = new Set<() => void>();
let ticker: ReturnType<typeof setInterval> | null = null;
/** Ortak saat: yüzlerce sayaç tek zamanlayıcıyla döner. */
export function useNow(everyMs = 10_000): number {
  const sub = useCallback((cb: () => void) => {
    ticks.add(cb);
    ticker ??= setInterval(() => {
      clock = Date.now();
      for (const f of ticks) f();
    }, 1000);
    return () => {
      ticks.delete(cb);
      if (!ticks.size && ticker) {
        clearInterval(ticker);
        ticker = null;
      }
    };
  }, []);
  return useSyncExternalStore(sub, () => Math.floor(clock / everyMs) * everyMs);
}
export function useMedia(query: string): boolean {
  return useSyncExternalStore((cb) => {
    const m = matchMedia(query);
    m.addEventListener('change', cb);
    return () => m.removeEventListener('change', cb);
  }, () => matchMedia(query).matches);
}
export const useWide = () => useMedia('(min-width: 900px)');

export function useDebounced<T>(value: T, ms = 200): T {
  const [v, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Uzun basış ayrıntı açar; kısa basış hızlı işi yapar. */
export function useLongPress(onTap: () => void, onLong: () => void, ms = 420) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const long = useRef(false);
  const at = useRef({ x: 0, y: 0 });
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      long.current = false;
      at.current = { x: e.clientX, y: e.clientY };
      stop();
      if (e.button === 0) timer.current = setTimeout(() => {
        long.current = true;
        navigator.vibrate?.(15);
        onLong();
      }, ms);
    },
    onPointerMove: (e: React.PointerEvent) => Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > 10 && stop(),
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onClick: () => {
      if (!long.current) onTap();
      long.current = false;
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (!long.current) {
        long.current = true;
        stop();
        onLong();
      }
    },
  };
}

export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s === null ? initial : (JSON.parse(s) as T);
    } catch {
      return initial;
    }
  });
  return [v, (x) => {
    set(x);
    localStorage.setItem(key, JSON.stringify(x));
  }];
}
