import { BRAND } from '@ubipos/core';
import clsx from 'clsx';

/** Marka imzası. Düz yazıdır: kasada yanlışlıkla dokunulup başka sayfa açılmasın. Bağlantısı Hakkında sayfasındadır. */
export const PoweredBy = ({ className }: { className?: string }) => <p lang="en" className={clsx('text-[15px] whitespace-nowrap', className)}>{BRAND.line}</p>;
