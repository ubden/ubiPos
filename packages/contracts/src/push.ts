import { z } from 'zod';

const zKey = z.string().regex(/^[\w-]{16,200}$/);
export const zPushSubscription = z.object({ endpoint: z.url({ protocol: /^https$/ }).max(1000), p256dh: zKey, auth: zKey });
export type PushSubscriptionInput = z.output<typeof zPushSubscription>;
export const zPushGone = z.object({ endpoint: z.string().max(1000) });

export const zNetworkSettings = z.object({
  /** Sertifikalı ikinci kapı: telefona uygulama kurmak ve kilitli ekran bildirimi için gerekir. */
  secure: z.boolean().default(false),
  /** Kilitli telefona bildirim. İnternet gerekir. */
  push: z.boolean().default(false),
});
export type NetworkSettings = z.output<typeof zNetworkSettings>;

export interface NetworkView {
  settings: NetworkSettings;
  port: number; securePort: number; guestPort: number; addresses: string[]; host: string;
  state: 'off' | 'on' | 'port_busy' | 'failed';
  /** Sertifikanın kısa parmak izi; telefondakiyle karşılaştırılabilir. */
  fingerprint: string | null;
  pushDevices: number;
}
/** Giriş yapmadan görülen güvenli bağlantı bilgisi. */
export interface TrustView { securePort: number | null; fingerprint: string | null; name: string }
