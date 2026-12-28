import type { CatalogView } from '@ubipos/contracts';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { catalogRows, csvMoney, FIELDS, toCsv } from './import-parse.ts';

export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
/** İçe aktarmanın tanıdığı sütunlarla yazar: dosya Excel'de düzenlenip geri alınabilir. */
export function useExport(c: CatalogView): () => void {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  return () => downloadText(`${t('exportFile')}.csv`, toCsv([FIELDS.map((x) => t(`import.field.${x}`)), ...catalogRows(c, (v) => csvMoney(v, f.currency, f.locale), (x) => t(`tax.${x}`))], f.locale));
}
