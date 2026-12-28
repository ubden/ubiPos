import type { AreaView, FloorView } from '@ubipos/contracts';
import type { Plan } from './editor-geometry.ts';

/** Sunucudaki masaların yalnız çizimle ilgili alanları; sipariş durumu değişince taslak değişmiş sayılmaz. */
export const toPlan = (f: FloorView, a: Pick<AreaView, 'id' | 'width' | 'height'>): Plan => ({
  width: a.width, height: a.height,
  tables: f.tables.filter((t) => t.areaId === a.id).map(({ id, name, seats, shape, x, y, w, h, rotation }) => ({ id, name, seats, shape, x, y, w, h, rotation })),
  decor: f.decor.filter((d) => d.areaId === a.id).map(({ id, kind, label, x, y, w, h, rotation }) => ({ id, kind, label, x, y, w, h, rotation })),
});
