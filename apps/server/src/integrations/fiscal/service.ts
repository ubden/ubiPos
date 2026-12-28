import type { PrintBlock, zRefund, zSettle } from '@qr/contracts';
import { inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { App, Ctx } from '../../kernel/app.ts';
import { countryOf } from '../../kernel/app.ts';
import { kickDrawer, printBill } from '../../modules/billing/print.ts';
import type { bills } from '../../modules/billing/schema.ts';
import type { dayClosures } from '../../modules/cash/schema.ts';
import type { LineRow, OrderRow } from '../../modules/orders/totals.ts';
import { fiscalRecords } from './schema.ts';

type Bill = typeof bills.$inferSelect;

/** Satışın mali cihazla buluştuğu tek yer. Cihaz yokken hiçbir şey beklemez ve fişi doğrudan bastırır. */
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
  /** Kapanmış hesap mali kayda girdiyse ödeme türü sonradan değiştirilemez; iade gerekir. */
  get locksBills(): boolean {
    return false;
  }
  start(): void {}
  async stop(): Promise<void> {}
  pendingCount(): number {
    return this.app.db.select({ n: sql<number>`count(*)` }).from(fiscalRecords).where(inArray(fiscalRecords.status, ['pending', 'failed'])).get()?.n ?? 0;
  }

  /** Satırlar mutfağa giderken; cihaz istiyorsa kaydı burada açılır. */
  linesSent(_ctx: Ctx, _order: OrderRow, _lines: LineRow[]): void {}
  lineVoided(_ctx: Ctx, _order: OrderRow, _line: LineRow, _qty: number): void {}

  /** Satışı cihazda yapan bağlantılarda önce cihaz, sonra kayıt; diğerlerinde yalnız kayıt. */
  async settle<T>(ctx: Ctx, _orderId: string, _input: z.output<typeof zSettle>, commit: () => T): Promise<T> {
    return ctx.tx(commit);
  }
  async refund<T>(ctx: Ctx, _billId: string, _input: z.output<typeof zRefund>, commit: () => T): Promise<T> {
    return ctx.tx(commit);
  }
  /** Hesap kapandığında, aynı işlem içinde. İmza bekleyen bağlantı fişi imzadan sonra bastırır. */
  billClosed(ctx: Ctx, bill: Bill, opts: { print: boolean; openDrawer: boolean }): void {
    if (opts.print) printBill(ctx, bill.id, { openDrawer: opts.openDrawer });
    else if (opts.openDrawer) kickDrawer(ctx);
  }
  dayClosed(_ctx: Ctx, _closure: typeof dayClosures.$inferSelect, _from: number): void {}
  receiptBlocks(_ctx: Ctx, _billId: string): { blocks: PrintBlock[]; isFiscal: boolean } {
    return { blocks: [], isFiscal: false };
  }
}
