/** Demo sayfası siteyle birlikte yenilenir; sürüm sorulmaz. */
import { UpdateService as Real } from '../../../apps/server/src/modules/updates/service.ts';

export class UpdateService extends Real {
  override start(): void {}
  override async check() {
    return this.view();
  }
}
