import { z } from 'zod';
import { zText } from './common.ts';

export const CALL_SOURCES = ['simulator', 'webhook', 'cidshow', 'netgsm', 'fritzbox'] as const;
export type CallSourceId = (typeof CALL_SOURCES)[number];
export const CALL_STATUSES = ['ringing', 'answered', 'ended', 'missed'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

const zHost = z.string().trim().max(200).regex(/^[\w.:-]*$/);
/** Ayar ekranının gönderdiği hâl. Parola yazılmadıysa eskisi kalır, boş metin siler. */
export const zCallerIdSave = z.object({
  webhook: z.object({ on: z.boolean() }),
  cidshow: z.object({ on: z.boolean(), dllPath: z.string().trim().max(400) }),
  netgsm: z.object({ on: z.boolean(), username: zText.max(60), password: z.string().max(200).optional() }),
  fritzbox: z.object({ on: z.boolean(), host: zHost }),
});
export type CallerIdSave = z.infer<typeof zCallerIdSave>;
/** Saklanan hâl; `key` ve `secret` şifrelidir. */
export interface CallerIdSettings {
  webhook: { on: boolean; key: string }; cidshow: { on: boolean; dllPath: string }; netgsm: { on: boolean; username: string; secret: string }; fritzbox: { on: boolean; host: string };
}
export const CALLER_ID_DEFAULTS: CallerIdSettings = { webhook: { on: false, key: '' }, cidshow: { on: false, dllPath: '' }, netgsm: { on: false, username: '', secret: '' }, fritzbox: { on: false, host: 'fritz.box' } };

/** off: kapalı, connecting: bağlanıyor, ready: çalışıyor, waiting: ilk haberi bekliyor, error: kullanıcı bir şey yapmalı. */
export type SourceState = 'off' | 'connecting' | 'ready' | 'waiting' | 'error';
export interface SourceHealth { state: SourceState; /** Ne olduğunu söyleyen kod; ekranda metne çevrilir. */ code: string | null; detail: string | null; /** Kaynaktan gelen son haber. */ lastAt: number | null }
export interface CallerIdView {
  webhook: { on: boolean; health: SourceHealth }; cidshow: { on: boolean; dllPath: string; supported: boolean; health: SourceHealth };
  netgsm: { on: boolean; username: string; hasPassword: boolean; health: SourceHealth }; fritzbox: { on: boolean; host: string; health: SourceHealth };
}
export const zTestCall = z.object({ number: z.string().trim().max(30).default(''), hidden: z.boolean().default(false) });

/** İlgilenilmeyen arama kartı ekranda bu kadar durur. */
export const CARD_MS = 180_000;
export interface CallView {
  id: string; source: CallSourceId; line: string; /** Gizli numarada boştur. */ number: string | null; name: string | null; status: CallStatus; at: number; handledAt: number | null; orderId: string | null;
  customer: { id: string; name: string; blocked: boolean; note: string; address: string; lastOrder: { id: string; at: number; total: number; items: string } | null } | null;
}
export const zHandleCall = z.object({ orderId: z.string().min(1).max(64).optional() });
