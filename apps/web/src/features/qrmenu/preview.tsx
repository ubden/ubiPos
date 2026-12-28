import type { GuestMenu, PreviewMessage, QrMenuSettings } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { guestUrl } from '../../lib/guest-url.ts';
import { Loading, Notice } from '../../ui/index.ts';
import { overlay } from './draft.ts';

const [W, H] = [390, 844];
/**
 * Misafir menüsünün kendisi, telefon çerçevesinde. Kaydedilmemiş ayar iletiyle gönderilir;
 * iletinin kimden geldiği iki tarafta da denetlenir.
 */
export function Preview({ draft, port }: { draft: QrMenuSettings; port: number }) {
  const { t, i18n } = useTranslation('qrmenu');
  const base = guestUrl(port);
  const { origin } = new URL(base);
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [lang, setLang] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['catalog', 'qr-preview', lang], queryFn: () => api.get<GuestMenu>(`/qr-menu/preview?lang=${lang || i18n.language}`), enabled: lang !== null, placeholderData: (old) => old });
  useEffect(() => {
    const on = (e: MessageEvent<PreviewMessage>) => {
      if (e.origin === origin && e.source === frame.current?.contentWindow && e.data?.type === 'qr-preview-ready') setLang(e.data.lang);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [origin]);
  useEffect(() => {
    if (data) frame.current?.contentWindow?.postMessage({ type: 'qr-preview', menu: overlay(data, draft) } satisfies PreviewMessage, origin);
  }, [data, draft, origin]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientHeight - 4) / (H + 20), el.clientWidth / (W + 20)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // https sayfa http çerçeve gösteremez.
  if (!port) return <Notice title={t('preview.httpsTitle')} action={<a className="flex min-h-11 items-center gap-2 font-semibold text-primary-text" href={`http://${location.hostname}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden className="size-5" />{t('openMenu')}</a>}>{t('preview.https')}</Notice>;
  return (
    <div ref={box} className="relative h-full min-h-0 w-full">
      {scale ? (
        <div className="mx-auto" style={{ width: (W + 20) * scale, height: (H + 20) * scale }}>
          <div className="origin-top-left overflow-hidden rounded-[44px] border-10 border-[#14202b] bg-white dark:border-[#435666]" style={{ width: W + 20, height: H + 20, transform: `scale(${scale})` }}>
            <iframe ref={frame} title={t('preview.title')} src={`${base}/?preview=${encodeURIComponent(location.origin)}`} className="block size-full border-0" />
          </div>
        </div>
      ) : null}
      {lang === null ? <div className="pointer-events-none absolute inset-0 grid place-items-center"><Loading /></div> : null}
    </div>
  );
}
