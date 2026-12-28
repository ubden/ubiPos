import { z } from 'zod';
import { zId, zText } from './common.ts';

export const zGuestCartLine = z.object({
  productId: zId, portionId: zId, qty: z.number().int().min(1).max(50), modifierIds: z.array(zId).max(40).default([]), note: zText.max(200).default(''),
});
export type GuestCartLine = z.infer<typeof zGuestCartLine>;
