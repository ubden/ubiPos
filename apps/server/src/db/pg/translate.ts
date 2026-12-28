/**
 * Programın SQLite için yazılmış sorgularını PostgreSQL'e çevirir. Sorgular tek yerde yazılır, iki veritabanında da aynı sonucu verir.
 * Genel bir çevirici değildir: yalnız Drizzle'ın ürettiği ve raporlarda elle yazılan biçimleri tanır; `pg-translate.test.ts` ve PostgreSQL ile çalışan bütün testler onu denetler.
 *
 * Aynı kalması için gözetilenler: boş değer sıralamada en küçüktür, metin bayt sırasıyla karşılaştırılır, `like` yalnız İngilizce harflerde büyük/küçük ayırmaz,
 * sırası söylenmeyen sorgu kayıtları ekleniş sırasıyla döndürür (`rowid`).
 */
type Kind = 'word' | 'name' | 'text' | 'param' | 'number' | 'op';
interface Token { kind: Kind; v: string; /** Önündeki boşluk. */ gap: string }

export interface Translated {
  /** Boşsa çalıştırılacak bir şey yoktur (PRAGMA gibi). */
  text: string;
  /** Yalnız ilk satırı isteyen çağrı için; büyük tablo boşuna okunmaz. */
  first: string;
  /** Her `$n` yerine gelecek değer: sırası ya da adı. */
  params: (number | string)[];
  /** Satır döndürür mü? */
  reader: boolean;
}

const PATTERN = /(\s+|--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^']|'')*')|("(?:[^"]|"")*"|`[^`]*`)|(\?|[@:$][A-Za-z_]\w*)|([A-Za-z_][\w$]*)|(\d+(?:\.\d+)?)|(\|\||<>|<=|>=|==|!=|::|->>|->|[^\s])/g;
export function tokenize(sql: string): Token[] {
  const out: Token[] = [];
  let gap = '';
  for (const m of sql.matchAll(PATTERN)) {
    if (m[1] !== undefined) {
      gap += m[1].startsWith('-') || m[1].startsWith('/') ? ' ' : m[1];
      continue;
    }
    const kind: Kind = m[2] !== undefined ? 'text' : m[3] !== undefined ? 'name' : m[4] !== undefined ? 'param' : m[5] !== undefined ? 'word' : m[6] !== undefined ? 'number' : 'op';
    out.push({ kind, v: kind === 'name' && m[0].startsWith('`') ? `"${m[0].slice(1, -1)}"` : m[0], gap });
    gap = '';
  }
  return out;
}
const op = (v: string, gap = ''): Token => ({ kind: 'op', v, gap });
const word = (v: string, gap = ' '): Token => ({ kind: 'word', v, gap });
const is = (t: Token | undefined, ...words: string[]): boolean => t?.kind === 'word' && words.includes(t.v.toLowerCase());
const print = (ts: Token[]): string => ts.map((t) => t.gap + t.v).join('').trim();
/** `open` konumundaki parantezin kapandığı yer. */
function closing(ts: Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < ts.length; i++) {
    if (ts[i]?.kind !== 'op') continue;
    if (ts[i]?.v === '(') depth++;
    else if (ts[i]?.v === ')' && --depth === 0) return i;
  }
  throw new Error('Sorguda kapanmayan parantez var.');
}
/** Aralıktaki en üst düzey virgüllerle ayrılan parçalar. */
function split(ts: Token[]): Token[][] {
  const out: Token[][] = [[]];
  let depth = 0;
  for (const t of ts) {
    if (t.kind === 'op' && t.v === '(') depth++;
    if (t.kind === 'op' && t.v === ')') depth--;
    if (t.kind === 'op' && t.v === ',' && !depth) out.push([]);
    else out.at(-1)?.push(t);
  }
  return out;
}

const TYPES: Record<string, string> = { integer: 'bigint', int: 'bigint', text: 'text COLLATE "C"', real: 'double precision', blob: 'bytea' };
/** Uzunluğu sınırsız sütunlar: PostgreSQL dizin satırı 2,7 KB'ı geçemez. SQLite'ta bu sütun dizine yalnız hız için girer. */
const TOO_WIDE = new Set(['"modifiers"']);

/** Tek satırlık değişiklikler: tırnak, yer tutucu, adı farklı sözcükler. */
function basics(src: Token[]): { ts: Token[]; params: (number | string)[] } {
  const params: (number | string)[] = [];
  const out: Token[] = [];
  let anonymous = 0;
  for (let i = 0; i < src.length; i++) {
    const t = src[i] as Token;
    const prev = out.at(-1);
    if (t.kind === 'param') {
      let at = t.v === '?' ? -1 : params.indexOf(t.v.slice(1));
      if (at < 0) at = params.push(t.v === '?' ? anonymous++ : t.v.slice(1)) - 1;
      // `x is ?` boş değerle de eşitlik sorar.
      if (is(prev, 'is') || (is(prev, 'not') && is(out.at(-2), 'is'))) {
        const not = is(prev, 'not');
        out.length -= not ? 2 : 1;
        out.push(word('is'), ...(not ? [] : [word('not')]), word('distinct'), word('from'));
      }
      out.push({ kind: 'param', v: `$${at + 1}`, gap: t.gap });
    } else if (t.kind === 'word' && /[a-z]/.test(t.v) && /[A-Z]/.test(t.v)) out.push({ ...t, kind: 'name', v: `"${t.v}"` });
    else if (is(t, 'indexed') && is(src[i + 1], 'by')) i += 2;
    else if (is(t, 'cross') && is(src[i + 1], 'join')) out.push({ ...(src[++i] as Token), gap: t.gap });
    else if (is(t, 'like')) {
      const pattern = src[++i] as Token;
      if (pattern.kind !== 'param' && pattern.kind !== 'text') throw new Error('like yalnız tek bir değerle kullanılabilir.');
      out.push({ ...t, v: 'ilike' });
      if (pattern.kind === 'param') out.push({ kind: 'param', v: `$${params.push(pattern.v === '?' ? anonymous++ : pattern.v.slice(1))}`, gap: pattern.gap });
      else out.push(pattern);
      out.push(word('escape'), { kind: 'text', v: "''", gap: ' ' });
    } else if (t.v === '+' && t.kind === 'op' && src[i + 1]?.kind !== 'number' && (!prev || (prev.kind === 'op' && prev.v !== ')') || is(prev, 'select', 'by', 'distinct', 'where', 'and', 'or', 'on', 'then', 'else', 'when', 'not'))) {
      // SQLite'a "dizin kullanma" demenin yolu; değeri değiştirmez.
      (src[i + 1] as Token).gap ||= t.gap;
    } else out.push({ ...t });
  }
  return { ts: out, params };
}
/** JSON işlevleri. `json_extract` her zaman metin verir; sayı gereken yerde sorgu onu `cast(… as integer)` içine alır. */
function functions(ts: Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i] as Token;
    if (ts[i + 1]?.v === '(' && is(t, 'json_extract', 'json_each', 'cast')) {
      const end = closing(ts, i + 1);
      const inner = functions(ts.slice(i + 2, end));
      if (is(t, 'cast')) out.push(t, op('('), ...inner.map((x, k) => (k === inner.length - 1 && is(x, 'integer') ? { ...x, v: 'bigint' } : x)), op(')'));
      else if (is(t, 'json_each')) {
        out.push({ ...t, v: 'jsonb_array_elements' }, op('('), op('('), ...inner, op(')'), op('::jsonb'), op(')'), ts[end + 1] as Token, op('(value)'));
        i = end + 1;
        continue;
      } else {
        const [from, path] = split(inner) as [Token[], Token[]];
        out.push(op('((', t.gap), ...from, op(`)::jsonb #>> '{${(path[0]?.v ?? '').slice(3, -1).replaceAll('.', ',')}}')`));
      }
      i = end;
    } else out.push(t);
  }
  return out;
}

const AFTER_ORDER = ['limit', 'offset', 'union', 'returning', 'for', 'rows', 'range'];
const NOT_ALIAS = ['where', 'join', 'inner', 'left', 'cross', 'on', 'order', 'group', 'limit', 'offset', 'having', 'union', 'natural', 'right', 'full', 'for'];
/** Bir `select` düzeyini baştan sona yürür: sıralama kurallarını SQLite'a uydurur, sırasız olana ekleniş sırasını ekler. İç sorgular aynı kuraldan geçer. */
function ordering(ts: Token[], top: boolean): Token[] {
  const out: Token[] = [];
  const select = is(ts[0], 'select');
  let from = -1;
  let tail = -1;
  let plain = select && !is(ts[1], 'distinct');
  let limited = false;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i] as Token;
    if (t.v === '(' && t.kind === 'op') {
      const end = closing(ts, i);
      if (from < 0 && is(ts[i - 1], 'count', 'sum', 'min', 'max', 'avg', 'total')) plain = false;
      // Seçilen sütunlarda, iç sorgu olmayan parantezin içindeki toplama da bu düzeyi tek satıra indirir: coalesce(sum(x), 0).
      else if (from < 0 && !is(ts[i + 1], 'select') && aggregates(ts.slice(i + 1, end))) plain = false;
      out.push(t, ...ordering(ts.slice(i + 1, end), false), ts[end] as Token);
      i = end;
    } else if (is(t, 'order') && is(ts[i + 1], 'by')) {
      let end = i + 2;
      for (let depth = 0; end < ts.length; end++) {
        const x = ts[end] as Token;
        if (x.kind === 'op' && x.v === '(') depth++;
        else if (x.kind === 'op' && x.v === ')') depth--;
        else if (!depth && is(x, ...AFTER_ORDER)) break;
      }
      plain = false;
      out.push(t, ts[i + 1] as Token);
      for (const [k, term] of split(ts.slice(i + 2, end)).entries()) {
        if (k) out.push(op(','));
        out.push(...ordering(term, false));
        if (!term.some((x) => is(x, 'nulls'))) out.push(word('nulls'), word(is(term.at(-1), 'desc') ? 'last' : 'first'));
      }
      i = end - 1;
    } else {
      if (is(t, 'from') && from < 0) from = out.length;
      if (is(t, 'group', 'union', 'having')) plain = false;
      if (is(t, 'limit', 'offset')) {
        if (is(t, 'limit')) limited = true;
        if (tail < 0) tail = out.length;
      }
      out.push(t);
    }
  }
  if (!plain || from < 0 || (!top && !limited)) return out;
  const table = out[from + 1] as Token;
  if (table.kind === 'op' || /^"?(pg_|information_schema|sqlite_)/.test(table.v)) return out;
  const next = is(out[from + 2], 'as') ? out[from + 3] : out[from + 2];
  const alias = next && (next.kind === 'name' || (next.kind === 'word' && !is(next, ...NOT_ALIAS))) ? next.v : table.v;
  out.splice(tail < 0 ? out.length : tail, 0, word('order'), word('by'), op(`${alias}.rowid`, ' '));
  return out;
}
function aggregates(ts: Token[]): boolean {
  for (let i = 0; i < ts.length; i++) {
    if (ts[i]?.v !== '(') continue;
    if (is(ts[i - 1], 'count', 'sum', 'min', 'max', 'avg', 'total')) return true;
    if (is(ts[i + 1], 'select')) i = closing(ts, i);
  }
  return false;
}

/** Drizzle, verilmeyen sütuna `null` yazar; kendiliğinden artan sütunda PostgreSQL varsayılanı ister. */
function insert(ts: Token[]): Token[] {
  const out: Token[] = [];
  let depth = 0;
  let values = false;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i] as Token;
    if (t.kind === 'op' && t.v === '(') depth++;
    if (t.kind === 'op' && t.v === ')') depth--;
    if (!depth && is(t, 'values')) values = true;
    if (!depth && is(t, 'on') && is(ts[i + 1], 'conflict')) {
      values = false;
      if (ts[i + 2]?.v === '(') {
        // Çakışma sütunları tablo adıyla yazılamaz.
        const end = closing(ts, i + 2);
        const cols = split(ts.slice(i + 3, end)).map((c) => c.at(-1) as Token);
        out.push(t, ts[i + 1] as Token, op('(', ' '), ...cols.flatMap((c, k) => [...(k ? [op(',')] : []), c]), op(')'));
        i = end;
        continue;
      }
    }
    out.push(values && depth === 1 && is(t, 'null') && (ts[i - 1]?.v === '(' || ts[i - 1]?.v === ',') ? { ...t, v: 'default' } : t);
  }
  return out;
}

function createTable(ts: Token[]): Token[] {
  const open = ts.findIndex((t) => t.v === '(');
  const items = split(ts.slice(open + 1, closing(ts, open)))
    // Tablolar arası bağlar şemadan ve en sonda kurulur; sırası gelmemiş tabloya bağ verilemez.
    .filter((c) => !is(c[0], 'foreign'))
    .map((c) => columnTypes(c));
  return [...ts.slice(0, open + 1), ...items.flatMap((c, i) => [...(i ? [op(',')] : []), ...c]), op(', "rowid" bigint GENERATED ALWAYS AS IDENTITY'), op(')')];
}
function columnTypes(ts: Token[]): Token[] {
  return ts.flatMap((t, i) => {
    if (t.kind !== 'word') return [t];
    const low = t.v.toLowerCase();
    if (TYPES[low]) return [{ ...t, v: TYPES[low] }];
    if (low === 'autoincrement') return [{ ...t, v: 'GENERATED BY DEFAULT AS IDENTITY' }];
    if ((low === 'true' || low === 'false') && is(ts[i - 1], 'default')) return [{ ...t, v: low === 'true' ? '1' : '0' }];
    return [t];
  });
}
function createIndex(ts: Token[]): Token[] {
  const open = ts.findIndex((t) => t.v === '(');
  const end = closing(ts, open);
  const cols = split(ts.slice(open + 1, end)).filter((c) => !c.some((t) => TOO_WIDE.has(t.v)));
  return [...ts.slice(0, open + 1), ...cols.flatMap((c, i) => [...(i ? [op(',')] : []), ...c, word('NULLS'), word(is(c.at(-1), 'desc') ? 'LAST' : 'FIRST')]), ...ts.slice(end)];
}
/** Yalnız "bu kayıt değişmez" tetikleyicileri: `… BEGIN SELECT RAISE(ABORT, 'neden'); END`. */
function createTrigger(ts: Token[]): string {
  const begin = ts.findIndex((t) => is(t, 'begin'));
  const reason = ts.slice(begin).find((t) => t.kind === 'text')?.v;
  if (begin < 0 || !reason || !ts.slice(begin).some((t) => is(t, 'raise'))) throw new Error('Bu tetikleyici PostgreSQL için çevrilemedi.');
  const when = ts.findIndex((t) => is(t, 'when'));
  const head = print(ts.slice(0, when < 0 ? begin : when));
  return `${head} FOR EACH ROW ${when < 0 ? '' : `WHEN (${print(ts.slice(when + 1, begin))}) `}EXECUTE FUNCTION ubipos_abort(${reason})`;
}

export function translate(sql: string): Translated {
  const src = tokenize(sql);
  while (src.at(-1)?.v === ';') src.pop();
  const none: Translated = { text: '', first: '', params: [], reader: false };
  if (!src.length || is(src[0], 'pragma')) return none;
  const { ts, params } = basics(src);
  const same = (text: string): Translated => ({ text, first: text, params, reader: false });
  if (is(ts[0], 'create')) {
    const what = ts.find((t) => is(t, 'table', 'index', 'trigger'));
    if (is(what, 'table')) return same(print(createTable(ts)));
    if (is(what, 'index')) return same(print(createIndex(ts)));
    if (is(what, 'trigger')) return same(createTrigger(ts));
    return same(print(ts));
  }
  if (is(ts[0], 'alter')) return same(print(columnTypes(ts)));
  if (is(ts[0], 'drop') && is(ts[1], 'trigger')) {
    const name = (ts.at(-1)?.v ?? '').replaceAll('"', '');
    return same(`DO $$ BEGIN EXECUTE (SELECT format('DROP TRIGGER %I ON %s', tgname, tgrelid::regclass) FROM pg_trigger WHERE tgname = '${name}' AND tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace = current_schema()::regnamespace)); END $$`);
  }
  let body = functions(ts);
  if (is(body[0], 'insert')) body = insert(body);
  const reads = is(body[0], 'select', 'with');
  body = ordering(body, true);
  const text = print(body);
  const bounded = reads && !limitedAtTop(body);
  return { text, first: bounded ? `${text} limit 1` : text, params, reader: reads || body.some((t) => is(t, 'returning')) };
}
function limitedAtTop(ts: Token[]): boolean {
  let depth = 0;
  for (const t of ts) {
    if (t.kind === 'op' && t.v === '(') depth++;
    else if (t.kind === 'op' && t.v === ')') depth--;
    else if (!depth && is(t, 'limit', 'offset')) return true;
  }
  return false;
}

/** Birden çok komutu ayırır; tetikleyicinin gövdesindeki noktalı virgül komutu bitirmez. */
export function statements(sql: string): string[] {
  const out: Token[][] = [[]];
  for (const t of tokenize(sql)) {
    const cur = out.at(-1) as Token[];
    const trigger = is(cur[0], 'create') && cur.slice(0, 4).some((x) => is(x, 'trigger')) && !is(cur.at(-1), 'end');
    if (t.v === ';' && t.kind === 'op' && !trigger) out.push([]);
    else cur.push(t);
  }
  return out.filter((x) => x.length).map(print);
}
