import { newId } from '@ubipos/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OrderScreen } from './order-screen.tsx';

/** Tezgâh satışı: ürünlere dokun, ödemeyi al, mutfağa kendiliğinden gider. */
export default function QuickPage() {
  const { t } = useTranslation();
  const [id, setId] = useState(newId);
  return <OrderScreen key={id} id={id} seed={{ id, type: 'quick' }} quick title={t('nav.quick')} onPaid={() => setId(newId())} />;
}
