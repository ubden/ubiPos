import { z } from 'zod';
import { zName } from './common.ts';

export const BACKUP_KINDS = ['folder', 'smb', 's3'] as const;
export const zBackupTarget = z.object({
  name: zName, active: z.boolean().default(true), keep: z.number().int().min(1).max(365).default(30),
  /** Yazılmazsa kayıtlı parola kalır. */
  secret: z.string().max(400).optional(),
}).and(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('folder'), config: z.object({ path: z.string().trim().min(1).max(400) }) }),
  z.object({ kind: z.literal('smb'), config: z.object({ path: z.string().trim().min(3).max(400), user: z.string().trim().max(120).default('') }) }),
  z.object({ kind: z.literal('s3'), config: z.object({
    endpoint: z.string().trim().max(300).default(''), region: z.string().trim().min(1).max(60).default('us-east-1'), bucket: z.string().trim().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]+$/),
    prefix: z.string().trim().max(200).default(''), accessKey: z.string().trim().min(1).max(200), pathStyle: z.boolean().default(true),
  }) }),
]));
export type BackupTargetInput = z.input<typeof zBackupTarget>;
export type BackupTarget = z.output<typeof zBackupTarget>;
export const zBackupSettings = z.object({ hour: z.number().int().min(0).max(23), keep: z.number().int().min(3).max(365) });

export interface BackupFileView { name: string; size: number; at: number; reason: string }
export type BackupTargetView = Omit<BackupTarget, 'secret'> & {
  id: string; hasSecret: boolean; lastOkAt: number | null; lastFile: string | null; error: string | null; errorAt: number | null;
};
export interface BackupView { files: BackupFileView[]; error: string | null; hour: number; keep: number; targets: BackupTargetView[] }
export const zRestoreRemote = z.object({ name: z.string().max(200), confirm: z.literal(true) });
