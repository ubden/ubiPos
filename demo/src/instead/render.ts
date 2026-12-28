/** Fiş çizimi olduğu gibi kalır; yalnız yazı tiplerinin inmesi beklenir. */
import { renderCanvas as draw } from '../../../apps/server/src/integrations/printing/render.ts';
import { fontsReady } from '../node/canvas.ts';

export * from '../../../apps/server/src/integrations/printing/render.ts';
export const renderCanvas: typeof draw = async (...a) => {
  await fontsReady();
  return draw(...a);
};
