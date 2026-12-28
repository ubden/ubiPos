import type { App } from '../../kernel/app.ts';
import { countryOf } from '../../kernel/app.ts';

export class FiscalService {
  readonly app: App;
  constructor(app: App) {
    this.app = app;
  }
  /** Almanya profilinde sertifikalı TSE tanımlanana kadar satışlar yalnızca eğitim amaçlıdır. */
  get training(): boolean {
    if (!this.app.settings.get('setupDone')) return false;
    const { adapter } = this.app.settings.get('fiscal');
    return countryOf(this.app).trainingWithoutFiscal && (adapter === 'none' || adapter === 'simulator');
  }
  start(): void {}
  async stop(): Promise<void> {}
}
