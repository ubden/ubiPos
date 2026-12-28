/** Misafir menüsünün adresi: programda ayrı kapıdadır, tarayıcı demosunda sayfanın altındadır. */
export function guestUrl(port: number): string {
  const inside = import.meta.env.VITE_MENU_URL as string | undefined;
  return inside ? `${location.origin}${inside}` : `${location.protocol}//${location.hostname}:${port}`;
}
