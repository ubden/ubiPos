import { DEFAULT_STAY, type StaySettings } from '@ubipos/contracts';
import { useTranslation } from 'react-i18next';
import { Field, Select } from '../../ui/index.ts';
import { Group } from '../settings/parts.tsx';
import { MIN } from './model.ts';
import { useSpan } from './use-reservations.ts';

const CHOICES = [30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360];
/** Masada kalma süresi: rezervasyon ve bekleme tahmini bundan hesaplanır. */
export function StaySection({ value = DEFAULT_STAY, onChange }: { value: StaySettings | undefined; onChange: (v: StaySettings) => void }) {
  const { t } = useTranslation('reservations');
  const span = useSpan();
  return (
    <Group title={t('stay.title')} hint={t('stay.hint')} className="grid gap-4 !space-y-0 sm:grid-cols-3">
      {(['two', 'four', 'more'] as const).map((k) => (
        <Field key={k} label={t(`stay.${k}`)}><Select value={String(value[k])} onChange={(v) => onChange({ ...value, [k]: Number(v) })} options={[...new Set([...CHOICES, value[k]])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: span(n * MIN) }))} /></Field>
      ))}
    </Group>
  );
}
