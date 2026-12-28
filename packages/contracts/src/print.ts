export type PrintSize = 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
export type PrintBlock =
  | { t: 'text'; v: string; size?: PrintSize; bold?: boolean; align?: 'left' | 'center' | 'right' }
  | { t: 'row'; l: string; r: string; size?: PrintSize; bold?: boolean }
  /** Adet + ad + tutar satırı; uzun ad tutarın altına taşmadan kırılır. */
  | { t: 'item'; qty: string; name: string; price?: string; size?: PrintSize; bold?: boolean; strike?: boolean }
  | { t: 'sub'; v: string; size?: PrintSize; bold?: boolean }
  | { t: 'rule'; style?: 'solid' | 'dash' | 'double' }
  | { t: 'gap'; n?: number }
  | { t: 'banner'; v: string }
  | { t: 'qr'; v: string; size?: number; caption?: string }
  | { t: 'image'; fileId: string; maxWidth?: number };

/** Yazıcıdan ve kâğıt genişliğinden bağımsız belge; önizleme, görüntü ve metin çıktısı buradan üretilir. */
export interface PrintDocument {
  title: string;
  lang: string;
  blocks: PrintBlock[];
  openDrawer?: boolean;
  buzz?: boolean;
}
