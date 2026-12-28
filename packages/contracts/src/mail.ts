import { z } from 'zod';
import { zText } from './common.ts';

const zMail = z.string().trim().max(200).regex(/^[^\s@,;<>]+@[^\s@,;<>]+$/);
export const zMailSettings = z.object({
  host: z.string().trim().max(200).default(''), port: z.number().int().min(1).max(65535).default(587), security: z.enum(['starttls', 'tls', 'none']).default('starttls'),
  user: z.string().trim().max(200).default(''), fromName: zText.max(80).default(''), fromAddress: z.union([zMail, z.literal('')]).default(''),
  /** Raporların ve uyarıların gideceği adresler. */
  to: z.array(zMail).max(10).default([]),
});
export type MailSettings = z.infer<typeof zMailSettings>;
export const zMailSave = zMailSettings.extend({ password: z.string().max(400).optional() });
export interface MailView extends MailSettings { hasPassword: boolean; ready: boolean; waiting: number; lastError: string | null }
