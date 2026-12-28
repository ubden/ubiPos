/** Demoda yedek alınacak bir klasör yoktur; kendiliğinden yedek de denenmez. */
import { BackupService as Real } from '../../../apps/server/src/modules/backup/service.ts';

export * from '../../../apps/server/src/modules/backup/service.ts';
export class BackupService extends Real {
  override start(): void {}
  override soon(): void {}
}
