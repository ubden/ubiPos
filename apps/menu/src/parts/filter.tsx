import type { Allergen } from '@ubipos/contracts';
import { type Filters, useModel } from '../model.ts';
import { tagKey, tagLabel } from '../tags.ts';
import { Sheet } from './sheet.tsx';

const toggle = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
export function Filter({ value, onChange, count }: { value: Filters; onChange: (f: Filters) => void; count: number }) {
  const { menu, t, close } = useModel();
  const products = menu.categories.flatMap((c) => c.products);
  const allergens = [...new Set(products.flatMap((p) => p.allergens))] as Allergen[];
  const tags = [...new Set(products.flatMap((p) => p.tags.map(tagKey)))];
  return (
    <Sheet title={t('filter')} footer={<><button type="button" className="plain-btn" disabled={!value.avoid.length && !value.tags.length} onClick={() => onChange({ ...value, avoid: [], tags: [] })}>{t('clear')}</button><button type="button" className="primary" onClick={close}>{t('showResults', { count })}</button></>}>
      {tags.length ? <fieldset className="group"><legend>{t('diet')}</legend><div className="chips">{tags.map((x) => <label key={x} className="chip"><input type="checkbox" checked={value.tags.includes(x)} onChange={() => onChange({ ...value, tags: toggle(value.tags, x) })} /><span>{tagLabel(t, x)}</span></label>)}</div></fieldset> : null}
      {allergens.length ? <fieldset className="group"><legend>{t('avoid')}</legend><div className="chips">{allergens.map((x) => <label key={x} className="chip"><input type="checkbox" checked={value.avoid.includes(x)} onChange={() => onChange({ ...value, avoid: toggle(value.avoid, x) })} /><span>{t(`allergen.${x}`)}</span></label>)}</div></fieldset> : null}
      <p className="small">{t('allergenNotice')}</p>
    </Sheet>
  );
}
