import type { FiscalCheck } from '@ubipos/contracts';
import type { OrderEntry, ReceiptAmounts } from '@ubipos/core';

/** Cihazdan dönen sorun. `certain` ise cihazda satış oluşmadığı kesindir; değilse sonucu sormak gerekir. */
export class FiscalError extends Error {
  /** errors.json anahtarı. */
  readonly code: string;
  readonly certain: boolean;
  /** Cihazın kendi açıklaması; ekranda ve kayıtta görünür. */
  readonly detail: string;
  constructor(code: string, certain: boolean, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.certain = certain;
    this.detail = detail.slice(0, 300);
  }
}

export type SalePaymentKind = 'cash' | 'card' | 'meal_card' | 'transfer' | 'account' | 'platform';
/** Cihaza giden satış. Satırların toplamı ödemelerin toplamına eşittir. */
export interface SaleDoc {
  /** Hesabın kimliği; cihazda başvuru kodu olarak saklanır. */
  reference: string;
  items: { name: string; qty: number; amount: number; rateBp: number }[];
  payments: { kind: SalePaymentKind; name: string; amount: number }[];
  total: number;
}
/** Cihazda çekilen kart; iade ve iptal için saklanır. */
export interface CardSlip {
  transactionId: string;
  amount: number;
  bankId?: number | undefined;
  bankReferenceNo?: string | undefined;
  /** İptal veya iade edildi. */
  returned?: boolean;
}
/** Yarım kalan satışın kaldığı yer; her adımda kayda yazılır. */
export interface SaleState {
  documentId?: string;
  cards?: CardSlip[];
  /** Cihaz satışı bitirdi, yalnız yerel kayıt eksik. */
  sold?: boolean;
  documentNo?: string | null;
}
export type Keep = (state: SaleState) => void;
export interface RefundDoc {
  amount: number;
  kind: SalePaymentKind;
  /** Satışta çekilen kartlar. */
  cards: CardSlip[];
  /** Satıştan sonra cihazda gün sonu alındı mı; kısmi iade ancak o zaman yapılır. */
  settled: boolean;
}

/** Satışı cihazın yaptığı bağlantı (yazarkasa). */
export interface RegisterAdapter {
  readonly kind: 'register';
  readonly id: string;
  readonly ready: boolean;
  /** Satış yapılmadığı kesinleşen ama cihazda açık kalmış olabilecek belgeler; yeni satışa engel olurlarsa iptal edilir. */
  readonly abandoned: Set<string>;
  sell(doc: SaleDoc, state: SaleState, keep: Keep): Promise<SaleState>;
  /** Belge cihazda ne durumda? `open` ise aynı satış `sell` ile tamamlanır. */
  check(state: SaleState): Promise<'sold' | 'not_sold' | 'open' | 'unknown'>;
  /** Açık kalan belgeyi iptal eder; iptal edilemezse hata verir. */
  cancel(state: SaleState): Promise<void>;
  refund(doc: RefundDoc, keep: Keep): Promise<SaleState>;
  closeDay(): Promise<{ documentNo: string | null }>;
  test(): Promise<FiscalCheck>;
  close(): void;
}

export interface TseTransaction {
  /** Rastgele UUIDv4. */
  id: string;
  processType: 'Kassenbeleg-V1' | 'Bestellung-V1';
  processData: string;
  receipt?: ReceiptAmounts;
  order?: OrderEntry[];
}
export interface TseSignature extends Record<string, unknown> {
  number: number;
  /** Epoch milisaniye. */
  start: number;
  end: number;
  counter: string;
  value: string;
  algorithm: string;
  timeFormat: string;
  publicKey: string;
  /** TSE'nin seri numarası. */
  serial: string;
  /** Üreticinin verdiği hazır karekod metni; yoksa kendimiz kurarız. */
  qr?: string;
}
/** Yapılmış satışı imzalayan bağlantı (TSE). */
export interface TseAdapter {
  readonly kind: 'tse';
  readonly id: string;
  readonly ready: boolean;
  /** Sertifikalı ve gerçek ortam; yalnız bu durumda eğitim kipi kalkar. */
  readonly certified: boolean;
  sign(tx: TseTransaction, signal: AbortSignal): Promise<TseSignature>;
  /** Kesinti bitti mi diye hafif bir yoklama. */
  probe(signal: AbortSignal): Promise<void>;
  test(): Promise<FiscalCheck>;
  /** Dışa aktarma sürerken modül imza veremez. */
  readonly exportBlocks: boolean;
  /** TSE'nin kendi kayıtları (TAR) dosyaya yazılır. */
  exportArchive(file: string): Promise<void>;
  /** Saatlik bakım: öz sınama, saat ayarı, yarım kalan işlemler. `idle`: şu an satış yok, uzun iş yapılabilir. */
  maintain?(idle: boolean): Promise<void>;
  close(): void;
}
export type FiscalAdapter = RegisterAdapter | TseAdapter;

export const errorText = (e: unknown): string => (e instanceof FiscalError ? e.message : e instanceof Error ? (e.name === 'AbortError' || e.name === 'TimeoutError' ? 'TIMEOUT' : e.message) : String(e)).slice(0, 300);
