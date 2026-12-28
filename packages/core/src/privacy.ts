import type { CountryCode } from './country.ts';

interface NoticeInput { name: string; address: string; phone: string; days: number }
/** Müşteriye gösterilecek aydınlatma metninin taslağı; metin ülkenin hukuk dilindedir ve işletme kendine göre düzenler. */
const NOTICES: Record<CountryCode, (v: NoticeInput) => string> = {
  TR: (v) => `KİŞİSEL VERİLERİN İŞLENMESİ HAKKINDA AYDINLATMA METNİ

Veri sorumlusu: ${v.name}${v.address ? `, ${v.address}` : ''}${v.phone ? `, ${v.phone}` : ''}

Hangi veriler: Adınız, telefon numaranız, teslimat adresiniz, sipariş ve rezervasyon kayıtlarınız, varsa cari hesap hareketleriniz ve bizi aradığınızda numaranız ile arama saati.

Neden: Siparişinizi hazırlamak ve teslim etmek, rezervasyonunuzu ve cari hesabınızı yürütmek, yasal kayıt yükümlülüklerini yerine getirmek.

Hukuki sebep: 6698 sayılı Kanunun 5. maddesinin 2. fıkrasındaki sözleşmenin ifası, hukuki yükümlülük ve meşru menfaat. Kampanya iletileri yalnız açık izninizle gönderilir.

Kiminle paylaşılır: Teslimat için kuryemizle, yasal zorunluluk olduğunda mali müşavirimiz ve yetkili kurumlarla. Kayıtlar işletmemizdeki bilgisayarda tutulur.

Ne kadar saklanır: Arama kayıtları ${v.days} gün, mali kayıtlar yasal süre boyunca saklanır.

Haklarınız: Kanunun 11. maddesine göre verilerinizi öğrenebilir, düzeltilmesini veya silinmesini isteyebilirsiniz. Başvuru için yukarıdaki iletişim bilgilerini kullanabilirsiniz.`,
  DE: (v) => `DATENSCHUTZHINWEISE

Verantwortlicher: ${v.name}${v.address ? `, ${v.address}` : ''}${v.phone ? `, ${v.phone}` : ''}

Welche Daten: Name, Telefonnummer, Lieferadresse, Bestellungen und Reservierungen, gegebenenfalls Ihr Kundenkonto sowie Rufnummer und Uhrzeit, wenn Sie uns anrufen.

Zweck und Rechtsgrundlage: Bestellung, Lieferung und Reservierung (Art. 6 Abs. 1 lit. b DSGVO), gesetzliche Aufbewahrungspflichten (lit. c), zügige Bearbeitung von Anrufen (berechtigtes Interesse, lit. f). Werbung erhalten Sie nur mit Ihrer Einwilligung (lit. a).

Empfänger: Unser Lieferpersonal, bei gesetzlicher Pflicht Steuerberater und Behörden. Die Daten werden auf einem Rechner in unserem Betrieb gespeichert.

Speicherdauer: Anrufdaten ${v.days} Tage, steuerlich relevante Daten für die gesetzliche Aufbewahrungsfrist.

Ihre Rechte: Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO). Eine Einwilligung können Sie jederzeit widerrufen. Sie können sich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO).`,
};
export const privacyNotice = (country: CountryCode, v: NoticeInput): string => NOTICES[country](v);
