import { zDate, zMoveReservation, zReservation, zReservationDay, zReservationStatus, zSeat, zTableQuery, zWaiting, zWaitingStatus } from '@ubipos/contracts';
import type { Router } from '../../kernel/http.ts';
import { printDay } from './print.ts';
import { dayView, knownGuest, moveReservation, reservationView, saveReservation, seat, setStatus, tableOptions } from './service.ts';
import { estimateWait, saveWaiting, seatWaiting, setWaiting, waitingList } from './waitlist.ts';

export function reservationRoutes(r: Router): void {
  const manage = { perm: 'reservations.manage' } as const;
  const id = (p: Record<string, string>) => p.id as string;

  r.get('/reservations', manage, (ctx, { query }) => dayView(ctx, query.date ? zDate.parse(query.date) : ctx.businessDate));
  r.get('/reservations/tables', manage, (ctx, { query }) => tableOptions(ctx, zTableQuery.parse(query)));
  r.get('/reservations/guest', manage, (ctx, { query }) => knownGuest(ctx, query.phone ?? ''));
  r.post('/reservations/print', manage, zReservationDay, (ctx, { body }) => ({ printed: printDay(ctx, body.date) }));
  r.get('/reservations/:id', manage, (ctx, { params }) => reservationView(ctx, id(params)));
  r.put('/reservations/:id', manage, zReservation, (ctx, { body, params }) => saveReservation(ctx, id(params), body));
  r.post('/reservations/:id/move', manage, zMoveReservation, (ctx, { body, params }) => moveReservation(ctx, id(params), body));
  r.post('/reservations/:id/status', manage, zReservationStatus, (ctx, { body, params }) => setStatus(ctx, id(params), body));
  r.post('/reservations/:id/seat', manage, zSeat, (ctx, { body, params }) => seat(ctx, id(params), body));

  r.get('/waitlist', manage, (ctx) => waitingList(ctx));
  r.get('/waitlist/estimate', manage, (ctx, { query }) => ({ minutes: estimateWait(ctx, Math.max(1, Number(query.guests) || 2)) }));
  r.put('/waitlist/:id', manage, zWaiting, (ctx, { body, params }) => saveWaiting(ctx, id(params), body));
  r.post('/waitlist/:id/status', manage, zWaitingStatus, (ctx, { body, params }) => setWaiting(ctx, id(params), body.status));
  r.post('/waitlist/:id/seat', manage, zSeat, (ctx, { body, params }) => seatWaiting(ctx, id(params), body));
}
