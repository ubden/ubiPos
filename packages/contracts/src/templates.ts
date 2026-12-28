import { z } from 'zod';
import { zText } from './common.ts';

/** Fiş şablonu: sıralı bölümler. Her bölüm açılıp kapanır, boyutu ve hizası değişir. */
export const TEMPLATE_KINDS = ['receipt', 'pre_bill', 'kitchen'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export const SECTION_SIZES = ['sm', 'md', 'lg', 'xl'] as const;
export const SECTION_ALIGNS = ['left', 'center', 'right'] as const;
const BILL = ['logo', 'name', 'company', 'title', 'info', 'staff', 'customer', 'items', 'totals', 'payments', 'tax', 'fiscal', 'wifi', 'text', 'qr'] as const;
const KITCHEN = ['title', 'subtitle', 'info', 'staff', 'course', 'items', 'note', 'text'] as const;
export type SectionType = (typeof BILL)[number] | (typeof KITCHEN)[number];
export const SECTIONS: Record<TemplateKind, readonly SectionType[]> = { receipt: BILL, pre_bill: BILL.filter((t) => t !== 'payments' && t !== 'tax'), kitchen: KITCHEN };
/** Kapatılamayan bölümler: bunlar olmadan fiş işini görmez veya kurala uymaz. */
export const LOCKED: Record<TemplateKind, readonly SectionType[]> = {
  receipt: ['name', 'company', 'title', 'info', 'items', 'totals', 'payments', 'tax', 'fiscal'], pre_bill: ['title', 'info', 'items', 'totals', 'fiscal'], kitchen: ['title', 'items', 'note'],
};
/** Kullanıcının istediği kadar ekleyebildiği bölümler. */
export const FREE_SECTIONS: readonly SectionType[] = ['text', 'qr'];
/** Yazısı olan, dolayısıyla boyutu ve hizası seçilebilen bölümler. */
export const styleOf = (type: SectionType): { size: boolean; align: boolean; bold: boolean } => ({
  size: !['logo', 'fiscal', 'qr'].includes(type), align: ['name', 'company', 'title', 'subtitle', 'text', 'wifi', 'staff', 'customer', 'course', 'note'].includes(type), bold: !['logo', 'fiscal', 'qr', 'totals'].includes(type),
});

export const zSection = z.object({
  id: z.string().min(1).max(60), type: z.enum([...new Set([...BILL, ...KITCHEN])] as [SectionType, ...SectionType[]]), on: z.boolean().default(true),
  size: z.enum(SECTION_SIZES).default('md'), align: z.enum(SECTION_ALIGNS).default('left'), bold: z.boolean().default(false), line: z.boolean().default(false),
  text: zText.max(400).default(''), caption: zText.max(80).default(''),
});
export type Section = z.infer<typeof zSection>;
export const zTemplate = z.array(zSection).min(1).max(40);

export const PRESETS = ['simple', 'large', 'compact'] as const;
export type Preset = (typeof PRESETS)[number];
const s = (type: SectionType, v: Partial<Section> = {}): Section => ({ id: type, type, on: true, size: 'md', align: 'left', bold: false, line: false, text: '', caption: '', ...v });
const head = { size: 'sm', align: 'center' } as const;
export function presetTemplate(kind: TemplateKind, preset: Preset = 'simple', footer = ''): Section[] {
  const big = preset === 'large';
  const tight = preset === 'compact';
  if (kind === 'kitchen') return [
    s('title', { size: tight ? 'lg' : 'xl', align: 'center', bold: true }), s('subtitle', { align: 'center', bold: true, size: big ? 'lg' : 'md' }), s('info', { bold: true, size: big ? 'lg' : 'md' }), s('staff', { on: !tight }),
    s('course', { size: tight ? 'md' : 'lg', bold: true }), s('items', { size: big ? 'xl' : tight ? 'md' : 'lg', bold: true, line: true }), s('note', { bold: true, line: true, size: big ? 'lg' : 'md' }),
  ];
  const body = big ? 'lg' : tight ? 'sm' : 'md';
  const pre = kind === 'pre_bill';
  return [
    s('logo', { on: !tight }), s('name', { size: tight ? 'md' : 'lg', align: 'center', bold: true }), s('company', { ...head, on: !pre || !tight }),
    s('title', { align: 'center', bold: true, size: tight ? 'sm' : 'md' }), s('info', { line: true, bold: true, size: body }), s('staff', { on: !tight, size: body }), s('customer', { size: body, line: true }),
    s('items', { line: true, size: body }), s('totals', { line: true, size: big ? 'xl' : tight ? 'md' : 'lg' }), ...(pre ? [] : [s('payments', { line: true, size: body }), s('tax', { line: true, size: 'sm' })]), s('fiscal', { line: true }),
    s('text', { id: 'footer', text: footer, align: 'center', size: tight ? 'sm' : 'md' }), s('wifi', { ...head, on: pre }), s('qr', { id: 'qr', on: false }),
  ];
}

/** Kaydedilen şablonu geçerli kılar: yabancı ve çift bölümler atılır, eksik zorunlu bölüm yerine konur. */
export function normalizeTemplate(kind: TemplateKind, list: Section[]): Section[] {
  const known = SECTIONS[kind];
  const seen = new Set<string>();
  const out: Section[] = [];
  for (const x of list) {
    const key = FREE_SECTIONS.includes(x.type) ? x.id : x.type;
    if (!known.includes(x.type) || seen.has(key)) continue;
    seen.add(key);
    out.push(LOCKED[kind].includes(x.type) ? { ...x, on: true } : x);
  }
  const base = presetTemplate(kind);
  base.forEach((b, i) => {
    if (FREE_SECTIONS.includes(b.type) || out.some((x) => x.type === b.type)) return;
    // Yeni sürümde gelen bölüm, varsayılan sırada kendinden öncekinin arkasına girer.
    const before = base.slice(0, i).reverse().find((p) => out.some((x) => x.id === p.id));
    out.splice(before ? out.findIndex((x) => x.id === before.id) + 1 : 0, 0, LOCKED[kind].includes(b.type) ? b : { ...b, on: false });
  });
  return out;
}

export interface TemplatesView { templates: Record<TemplateKind, Section[]> }

/** Hazır görünümü uygular; kullanıcının yazıları ve QR kodları yerinde kalır. */
export function applyPreset(kind: TemplateKind, preset: Preset, current: Section[]): Section[] {
  const base = presetTemplate(kind, preset);
  const own = current.filter((x) => FREE_SECTIONS.includes(x.type));
  const size = base.find((x) => x.id === 'footer')?.size ?? 'md';
  const out = base.filter((x) => !FREE_SECTIONS.includes(x.type));
  // Serbest bölüm, önceki düzende hangi bölümün altındaysa yine onun altına konur.
  for (const x of own) {
    const before = current.slice(0, current.indexOf(x)).reverse().find((p) => out.some((o) => o.id === p.id));
    out.splice(before ? out.findIndex((o) => o.id === before.id) + 1 : 0, 0, x.type === 'text' ? { ...x, size } : x);
  }
  return out;
}
