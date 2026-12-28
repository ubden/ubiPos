import type { PrintDocument } from '@ubipos/contracts';

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
/** Fiş belgesinin e-postaya uygun hâli: düz metin ve sade tablo. */
export function documentMail(doc: PrintDocument): { text: string; html: string } {
  const text: string[] = [];
  const rows: string[] = [];
  const line = (html: string, style = '') => rows.push(`<tr><td colspan="2" style="padding:3px 0;${style}">${html}</td></tr>`);
  for (const b of doc.blocks) {
    if (b.t === 'text' || b.t === 'banner') {
      text.push(b.v);
      const bold = b.t === 'banner' || b.bold;
      line(esc(b.v).replaceAll('\n', '<br>'), `${bold ? 'font-weight:700;' : ''}${b.t === 'text' && b.size === 'lg' ? 'font-size:18px;' : ''}`);
    } else if (b.t === 'row') {
      text.push(`${b.l}${b.l ? ': ' : ''}${b.r}`);
      rows.push(`<tr style="${b.bold ? 'font-weight:700;' : ''}"><td style="padding:3px 24px 3px 0">${esc(b.l)}</td><td style="padding:3px 0;text-align:right;white-space:nowrap">${esc(b.r)}</td></tr>`);
    } else if (b.t === 'sub') {
      text.push(`  ${b.v}`);
      line(esc(b.v), 'padding-left:16px;color:#566876;');
    } else if (b.t === 'rule') {
      text.push('');
      rows.push('<tr><td colspan="2" style="border-top:1px solid #cfd8de;height:8px"></td></tr>');
    }
  }
  return { text: text.join('\n').trim(), html: `<table style="border-collapse:collapse;font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#14212b;min-width:320px">${rows.join('')}</table>` };
}
