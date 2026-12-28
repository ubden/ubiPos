import type { App } from '../../kernel/app.ts';

export class PushService {
  readonly app: App;
  constructor(app: App) {
    this.app = app;
  }
  start(): void {}
  stop(): void {}
  notify(_to: { roleIds?: string[]; userIds?: string[] }, _message: { title: string; body: string; tag?: string; url?: string }): void {}
}
