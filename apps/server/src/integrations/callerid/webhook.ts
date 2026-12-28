import type { CallStatus, SourceHealth } from '@ubipos/contracts';
import { type CallEvent, type CallerSource, cleanNumber, type Emit, Health } from './adapter.ts';

const TYPES: Record<string, CallStatus> = {
  // Verimor: ringing, answer, hangup. Bulutfon: call_init…, call_hangup, missing_call. Android: RINGING, OFFHOOK, IDLE.
  ringing: 'ringing', ring: 'ringing', incoming: 'ringing', call_init: 'ringing', call_init_extension: 'ringing', call_init_group: 'ringing', call_init_menu: 'ringing', call_init_manu: 'ringing', incoming_call: 'ringing', incoming_call_extension: 'ringing', incoming_call_group: 'ringing',
  answer: 'answered', answered: 'answered', offhook: 'answered', hangup: 'ended', call_hangup: 'ended', ended: 'ended', idle: 'ended', missing_call: 'missed', missed: 'missed',
};
const pick = (v: Record<string, string>, keys: string[]) => keys.map((k) => v[k]).find((x) => x) ?? '';
const INBOUND = new Set(['inbound', 'incoming', 'in']);

/** İlk düzeydeki düz değerler; iç içe gelen `data` nesnesi de açılır. */
export function flatten(...parts: unknown[]): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (o: unknown, deep: boolean) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    for (const [k, v] of Object.entries(o).slice(0, 60)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k.toLowerCase()] = String(v).trim().slice(0, 300);
      else if (deep) add(v, false);
    }
  };
  for (const p of parts) add(p, true);
  return out;
}

export type HookResult = { kind: 'empty' | 'ignored' | 'unfilled' } | { kind: 'events'; events: CallEvent[] };
/** Santralden veya telefondaki uygulamadan gelen isteği ortak dile çevirir. */
export function readHook(v: Record<string, string>, at = Date.now()): HookResult {
  const word = pick(v, ['event_type', 'event', 'state', 'type', 'status']).toLowerCase();
  const has = ['number', 'caller_id_number', 'caller', 'phone', 'from', 'incoming_number', 'caller_id'].find((k) => k in v);
  if (!word && !has) return { kind: 'empty' };
  const direction = (v.direction ?? '').toLowerCase();
  if (direction && !INBOUND.has(direction)) return { kind: 'ignored' };
  const type = word ? TYPES[word] : 'ringing';
  if (!type) return { kind: 'ignored' };
  const raw = has ? (v[has] ?? '') : '';
  // Uygulamadaki değişken yanlış yazıldıysa numara yerine adı gelir: {call_number}, %CNUM
  if (/[{}[\]%]/.test(raw)) return { kind: 'unfilled' };
  const callId = pick(v, ['call_uuid', 'uuid', 'unique_id', 'call_id', 'callid']);
  const name = pick(v, ['name', 'contact', 'caller_name']);
  const base = { source: 'webhook' as const, ...(callId ? { callId } : {}), line: pick(v, ['line', 'callee', 'destination_number', 'to', 'sim']), number: cleanNumber(raw), ...(name && !/[{}[\]%]/.test(name) ? { name: name.slice(0, 80) } : {}), at, raw: v };
  // Kapanış haberi görüşme olup olmadığını da söyler: Verimor `answered`, Bulutfon `talk_duration`.
  const talked = 'answered' in v ? v.answered === 'true' || v.answered === '1' : 'talk_duration' in v ? Number(v.talk_duration) > 0 : null;
  const types: CallStatus[] = type === 'ended' && talked !== null ? (talked ? ['answered', 'ended'] : ['missed']) : [type];
  return { kind: 'events', events: types.map((t) => ({ ...base, type: t })) };
}

/** Adrese gelen istekleri bekler; bağlantıyı karşı taraf kurar. */
export class WebhookSource implements CallerSource {
  readonly #state = new Health();
  #emit: Emit | null = null;
  start(emit: Emit): void {
    this.#emit = emit;
    this.#state.set('waiting');
  }
  stop(): void {
    this.#emit = null;
    this.#state.set('off');
  }
  health(): SourceHealth {
    return this.#state.value;
  }
  take(values: Record<string, string>): HookResult['kind'] {
    const r = readHook(values);
    this.#state.heard();
    if (r.kind === 'unfilled') this.#state.set('error', 'UNFILLED');
    else this.#state.set('ready');
    if (r.kind === 'events') for (const e of r.events) this.#emit?.(e);
    return r.kind;
  }
}
