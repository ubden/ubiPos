import { type Cell, type CellEnv, type CellKind, cellText, isNumber } from '@ubipos/contracts';
import { currencyDigits, localParts } from '@ubipos/core';
import { zip } from '../../kernel/zip.ts';

export interface SheetColumn { title: string; kind: CellKind; width?: number }
export interface Sheet {
  name: string;
  /** Tablonun üstündeki satırlar: işletme, rapor, dönem. İlki kalındır. */
  head: string[];
  columns: SheetColumn[];
  rows: Iterable<Cell[]>;
  total?: Cell[] | undefined;
}

// XML 1.0'da yasak denetim karakterleri dosyayı bozar.
// biome-ignore lint/suspicious/noControlCharactersInRegex: aranan tam olarak bunlar
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
const xml = (s: string) => s.replace(BAD, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** Tam sayıyı bölmeden ondalık yazar: 12345 → 123.45; kuruş kayan noktaya hiç girmez. */
export function decimal(n: number, digits: number, point = '.'): string {
  const s = String(Math.abs(n)).padStart(digits + 1, '0');
  return `${n < 0 ? '-' : ''}${digits ? `${s.slice(0, -digits)}${point}${s.slice(-digits)}` : s}`;
}
export function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
// Excel günü 30.12.1899'dan sayar.
const serial = (ms: number) => ms / 86_400_000 + 25_569;
/** Anı, yerel saati UTC'ymiş gibi taşıyan milisaniyeye çevirir. Fark saat başına bir kez hesaplanır; yüz binlerce satırda takvim çözümü yapılmaz. */
export function localClock(timeZone: string): (at: number) => number {
  const shift = new Map<number, number>();
  return (at) => {
    const slot = Math.floor(at / 900_000);
    let d = shift.get(slot);
    if (d === undefined) {
      const p = localParts(slot * 900_000, timeZone);
      shift.set(slot, (d = Date.parse(`${p.date}T00:00:00Z`) + (p.hour * 60 + p.minute) * 60_000 - slot * 900_000));
    }
    return at + d;
  };
}
export function currencySymbol(currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find((p) => p.type === 'currency')?.value ?? currency;
}

const FORMATS = ['text', 'int', 'qty', 'money', 'percent', 'minutes', 'date', 'month', 'dateTime'] as const;
type Format = (typeof FORMATS)[number];
const formatOf = (k: CellKind): Format => (k === 'week' ? 'date' : (FORMATS as readonly string[]).includes(k) ? (k as Format) : 'text');

/** Küçük .xlsx yazıcı: gerçek sayı ve tarih, para biçimi, sabit başlık. Tablolar parça parça yazılır; yüz binlerce satır tek dizgede birikmez. */
export function xlsx(sheets: Sheet[], e: CellEnv, title: string): Buffer {
  const digits = currencyDigits(e.currency);
  const money = `#,##0${digits ? `.${'0'.repeat(digits)}` : ''}\\ "${currencySymbol(e.currency, e.locale)}"`;
  const codes: Record<Format, string> = { text: '@', int: '#,##0', qty: '#,##0.0##', money: `${money};[Red]\\-${money}`, percent: '0.0%', minutes: '[h]:mm', date: 'dd.mm.yyyy', month: 'mmmm yyyy', dateTime: 'dd.mm.yyyy hh:mm' };
  const N = FORMATS.length;
  // Biçim sırası: 0 düz, 1 başlık yazısı, 2/3 sütun başlığı (sola, sağa), sonra her tür için olağan ve toplam satırı.
  const HEAD = 4;
  const xfs = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    ...['left', 'right'].map((h) => `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center" wrapText="1"/></xf>`),
    ...FORMATS.map((f, i) => `<xf numFmtId="${f === 'text' ? 0 : 164 + i}" fontId="0" fillId="0" borderId="0" xfId="0"${f === 'text' ? '' : ' applyNumberFormat="1"'}/>`),
    ...FORMATS.map((f, i) => `<xf numFmtId="${f === 'text' ? 0 : 164 + i}" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"${f === 'text' ? '' : ' applyNumberFormat="1"'}/>`),
  ];
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="${N}">${FORMATS.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(codes[f])}"/>`).join('')}</numFmts>`
    + '<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEFF3"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF9AA3B2"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF9AA3B2"/></top><bottom/><diagonal/></border></borders>'
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  const local = localClock(e.timeZone);
  const text = (ref: string, style: number, s: string) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(s)}</t></is></c>`;
  const cell = (ref: string, kind: CellKind, v: Cell, total: boolean): string => {
    // Tam miktar tam sayı biçimiyle yazılır; ondalık biçim Excel'de "3," gibi boş virgül bırakır.
    const f = kind === 'qty' && Number(v) % 1000 === 0 ? 'int' : formatOf(kind);
    const style = HEAD + FORMATS.indexOf(f) + (total ? N : 0);
    if (v === null || v === '') return total ? `<c r="${ref}" s="${style}"/>` : '';
    const num = (n: string | number) => `<c r="${ref}" s="${style}"><v>${n}</v></c>`;
    if (f === 'money') return num(decimal(Number(v), digits));
    if (f === 'int') return num(kind === 'qty' ? Number(v) / 1000 : Number(v));
    if (f === 'qty') return num(decimal(Number(v), 3));
    if (f === 'percent') return num(decimal(Number(v), 4));
    if (f === 'minutes') return num(Number(v) / 1440);
    if (f === 'date' || f === 'month') return num(serial(Date.parse(`${v}T00:00:00Z`)));
    if (f === 'dateTime') {
      return num(serial(Math.floor(local(Number(v)) / 60_000) * 60_000));
    }
    return text(ref, style, cellText(kind, v, e));
  };
  const names = new Set<string>();
  const nameOf = (s: string) => {
    const base = s.replace(/[[\]:*?/\\']/g, ' ').trim().slice(0, 31) || '1';
    let name = base;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `${base.slice(0, 28)} ${i}`;
    names.add(name.toLowerCase());
    return name;
  };
  const files: { name: string; data: Buffer | string }[] = [];
  const titles = sheets.map((s) => nameOf(s.name));
  sheets.forEach((s, n) => {
    const chunks: Buffer[] = [];
    const letters = s.columns.map((_, i) => columnName(i));
    const top = s.head.length + (s.head.length ? 2 : 1);
    let buf = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${n ? '' : ' tabSelected="1"'}><pane ySplit="${top}" topLeftCell="A${top + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
      + `<cols>${s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? Math.max(i ? 13 : 26, Math.min(30, c.title.length + 3))}" customWidth="1"/>`).join('')}</cols><sheetData>`;
    s.head.forEach((h, i) => (buf += `<row r="${i + 1}">${text(`A${i + 1}`, i ? 0 : 1, h)}</row>`));
    buf += `<row r="${top}">${s.columns.map((c, i) => text(`${letters[i]}${top}`, isNumber(c.kind) ? 3 : 2, c.title)).join('')}</row>`;
    let r = top;
    const write = (row: Cell[], total: boolean) => {
      r += 1;
      buf += `<row r="${r}">`;
      for (let i = 0; i < s.columns.length; i++) buf += total && !i ? text(`A${r}`, HEAD + N, e.t('reports:total')) : cell(`${letters[i]}${r}`, (s.columns[i] as SheetColumn).kind, row[i] ?? (i ? null : e.t('reports:none')), total);
      buf += '</row>';
      if (buf.length > 1_000_000) {
        chunks.push(Buffer.from(buf));
        buf = '';
      }
    };
    for (const row of s.rows) write(row, false);
    if (s.total) write(s.total, true);
    buf += '</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>';
    chunks.push(Buffer.from(buf));
    files.push({ name: `xl/worksheets/sheet${n + 1}.xml`, data: Buffer.concat(chunks) });
  });
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG = 'http://schemas.openxmlformats.org/package/2006';
  return zip([
    { name: '[Content_Types].xml', data: `${X}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${files.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `${X}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${PKG}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `${X}<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title><dc:creator>ubiPos</dc:creator></cp:coreProperties>` },
    { name: 'xl/workbook.xml', data: `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${titles.map((t, i) => `<sheet name="${xml(t)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `${X}<Relationships xmlns="${PKG}/relationships">${files.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${files.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: styles },
    ...files,
  ]);
}
