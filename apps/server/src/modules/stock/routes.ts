import { type StockDocumentKind, zCount, zId, zIngredient, zPurchase, zRecipe, zSupplier, zTransfer, zWarehouse, zWaste } from '@ubipos/contracts';
import { z } from 'zod';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { count, documentList, documentView, purchase, reverse, transfer, waste } from './documents.ts';
import { archiveIngredient, archiveSupplier, archiveView, archiveWarehouse, ingredientDetail, recipeList, restore, saveIngredient, saveRecipe, saveSupplier, saveWarehouse, stockView, supplierList } from './service.ts';

const KINDS: readonly StockDocumentKind[] = ['purchase', 'waste', 'count', 'transfer'];

export function stockRoutes(r: Router): void {
  const id = (p: Record<string, string>) => p.id as string;
  const view = { perm: 'stock.view' } as const;
  const manage = { perm: 'stock.manage' } as const;
  // Reçete menü ekranından da yazılır; orada yeni malzeme açılabilir.
  const recipe: { anyPerm: ('stock.manage' | 'catalog.manage')[] } = { anyPerm: ['stock.manage', 'catalog.manage'] };

  r.get('/stock', { anyPerm: ['stock.view', 'catalog.manage'] }, stockView);
  r.get('/stock/archive', manage, archiveView);
  r.post('/stock/archive/:kind/:id/restore', manage, zEmpty, (ctx, { params }) => restore(ctx, params.kind === 'suppliers' ? 'suppliers' : 'ingredients', id(params)));

  r.get('/stock/ingredients/:id', view, (ctx, { params }) => ingredientDetail(ctx, id(params)));
  r.put('/stock/ingredients/:id', recipe, zIngredient, (ctx, { body, params }) => {
    saveIngredient(ctx, id(params), body);
    return { id: id(params) };
  });
  r.delete('/stock/ingredients/:id', manage, (ctx, { params }) => archiveIngredient(ctx, id(params)));

  r.get('/stock/recipes', { anyPerm: ['stock.view', 'catalog.manage'] }, recipeList);
  r.put('/stock/recipes/:kind/:id', recipe, zRecipe, (ctx, { body, params }) => saveRecipe(ctx, params.kind === 'modifier' ? 'modifier' : 'product', id(params), body));

  r.put('/stock/warehouses/:id', manage, zWarehouse, (ctx, { body, params }) => saveWarehouse(ctx, id(params), body));
  r.delete('/stock/warehouses/:id', manage, (ctx, { params }) => archiveWarehouse(ctx, id(params)));
  r.get('/stock/suppliers', view, supplierList);
  r.put('/stock/suppliers/:id', manage, zSupplier, (ctx, { body, params }) => saveSupplier(ctx, id(params), body));
  r.delete('/stock/suppliers/:id', manage, (ctx, { params }) => archiveSupplier(ctx, id(params)));

  r.get('/stock/documents', view, (ctx, { query }) => documentList(ctx, KINDS.find((k) => k === query.kind), Number(query.before) || undefined));
  r.get('/stock/documents/:id', view, (ctx, { params }) => documentView(ctx, id(params)));
  r.post('/stock/purchases', manage, zPurchase, (ctx, { body }) => {
    purchase(ctx, body);
    return documentView(ctx, body.id);
  });
  r.post('/stock/wastes', manage, zWaste, (ctx, { body }) => {
    waste(ctx, body);
    return documentView(ctx, body.id);
  });
  r.post('/stock/transfers', manage, zTransfer, (ctx, { body }) => {
    transfer(ctx, body);
    return documentView(ctx, body.id);
  });
  r.post('/stock/counts', manage, zCount, (ctx, { body }) => {
    count(ctx, body);
    return documentView(ctx, body.id);
  });
  r.post('/stock/documents/:id/reverse', manage, z.object({ id: zId }), (ctx, { body, params }) => documentView(ctx, reverse(ctx, id(params), body.id)));
}
