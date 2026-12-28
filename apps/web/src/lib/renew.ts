import { useLink } from './live.ts';
import { sending } from './order-queue.ts';

/** Açık pencere, yazılmakta olan bir alan, kaydedilmemiş değişiklik veya gönderilmeyi bekleyen sipariş varken sayfa yenilenmez. */
function busy(): boolean {
  const at = document.activeElement;
  return sending() || !!document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open], [data-unsaved]') || ((at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && at.type !== 'checkbox' && at.value !== '');
}
function renew(): void {
  if (busy()) setTimeout(renew, 3000);
  else location.reload();
}
/** Sunucu güncellenince açık ekranlar da kendiliğinden yeni sürüme geçer. */
export function followVersion(): void {
  useLink.subscribe((s, old) => {
    if (old.version && s.version !== old.version) renew();
  });
}
