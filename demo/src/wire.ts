/** Sekme ile tarayıcı içindeki sunucu arasında gidip gelen iletiler. */
export type Door = 'staff' | 'guest';
export type Texts = Record<string, string>;
export type Part = [name: string, value: string | File];

export type ToServer =
  | { k: 'ask'; id: number; door: Door; method: string; url: string; headers: Texts; body: string | Part[] | null; jar: Texts }
  | { k: 'drop'; id: number }
  | { k: 'live'; id: number; jar: Texts }
  | { k: 'say'; id: number; data: string }
  | { k: 'hang'; id: number }
  | { k: 'bye' };

export interface Ready {
  /** Demo saatinin gerçek saatten farkı: veriler belli bir akşamın yoğun saatinde hazırlanmıştır. */
  shift: number;
  /** QR menünün açılacağı masa. */
  table: string | null;
  /** Hazır verideki ürün görsellerinin sitedeki adresi. */
  pictures: Texts;
}
export type ToPage =
  | ({ k: 'ready' } & Ready)
  | { k: 'failed'; why: string }
  | { k: 'answer'; id: number; status: number; headers: Texts; body: ArrayBuffer | null; jar: Record<string, string | null> }
  | { k: 'heard'; id: number; data: string }
  | { k: 'ended'; id: number; code: number };
