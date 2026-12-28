import type { App } from '../../kernel/app.ts';

export class CallerIdService {
  readonly app: App;
  constructor(app: App) {
    this.app = app;
  }
  start(): void {}
  async stop(): Promise<void> {}
}
