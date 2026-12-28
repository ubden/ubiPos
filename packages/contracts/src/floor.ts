import { z } from 'zod';
import { zColor, zId, zName } from './common.ts';
import type { TableView } from './orders.ts';

const zGeo = { x: z.number().int().min(-2000).max(10_000), y: z.number().int().min(-2000).max(10_000), w: z.number().int().min(16).max(4000), h: z.number().int().min(8).max(4000), rotation: z.number().int().min(0).max(359).default(0) };
export const zArea = z.object({ name: zName, color: zColor, sort: z.number().int().min(0).default(0) });
/** Editör bölgenin tamamını tek seferde kaydeder. */
export const zFloorPlan = z.object({
  width: z.number().int().min(400).max(6000),
  height: z.number().int().min(300).max(6000),
  tables: z.array(z.object({ id: zId, name: z.string().trim().min(1).max(20), seats: z.number().int().min(1).max(100), shape: z.enum(['square', 'round', 'rect', 'booth', 'bar']), ...zGeo })).max(400),
  decor: z.array(z.object({ id: zId, kind: z.enum(['wall', 'plant', 'counter', 'door', 'text']), label: z.string().max(60).nullable().default(null), ...zGeo })).max(400),
});
export type FloorPlanInput = z.input<typeof zFloorPlan>;
export interface DecorView { id: string; areaId: string; kind: 'wall' | 'plant' | 'counter' | 'door' | 'text'; label: string | null; x: number; y: number; w: number; h: number; rotation: number }
export interface AreaView { id: string; name: string; color: string; width: number; height: number; sort: number }
export interface FloorView { areas: AreaView[]; tables: TableView[]; decor: DecorView[] }
