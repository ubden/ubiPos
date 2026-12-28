import { z } from 'zod';

export const zUpdateSettings = z.object({
  /** Yeni sürüm var mı diye bakılsın. Kapalıysa program internete bu iş için hiç çıkmaz. */
  check: z.boolean().default(true),
  /** Yeni sürüm, kimse çalışmıyorken kendiliğinden kurulsun. */
  auto: z.boolean().default(true),
});
export type UpdateSettings = z.output<typeof zUpdateSettings>;
/**
 * Bu kurulum nasıl güncellenir? `self`: program kendisi kurar. Ötekilerde yalnız haber verilir:
 * `docker` yeni imaj çekilir, `store` Microsoft Store günceller, `package` indirilen paket elle açılmıştır, `source` kaynak kodundan çalışıyordur.
 */
export type UpdateWay = 'self' | 'docker' | 'store' | 'package' | 'source';
export interface ReleaseView { version: string; notes: string; url: string; publishedAt: string }
export interface UpdateView extends UpdateSettings {
  version: string;
  way: UpdateWay;
  /** Kurulu olandan yeni sürüm; güncelse boştur. */
  release: ReleaseView | null;
  checkedAt: number | null;
  error: 'offline' | 'failed' | null;
  busy: boolean;
}
