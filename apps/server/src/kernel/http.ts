import type { Permission } from '@ubipos/contracts';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type ZodType, z } from 'zod';
import { idempotency } from '../modules/system/schema.ts';
import type { App, Ctx } from './app.ts';
import { AppError } from './errors.ts';
import type { LiveView } from './live-view.ts';

export interface Guard {
  /** 'user' varsayılandır; 'device' eşlenmiş cihaz yeter; 'none' herkese açık. */
  auth?: 'user' | 'device' | 'none';
  perm?: Permission;
  /** Listedeki yetkilerden herhangi biri yeter. */
  anyPerm?: Permission[];
  bodyLimit?: number;
}
interface Input<B> {
  body: B;
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  req: FastifyRequest;
  reply: FastifyReply;
}
type Handler<B, R> = (ctx: Ctx, input: Input<B>) => R;
export type ContextFactory = (req: FastifyRequest, guard: Guard) => Promise<Ctx>;

const pathParams = (req: FastifyRequest) => (req.params ?? {}) as Record<string, string>;
const query = (req: FastifyRequest) => (req.query ?? {}) as Record<string, string | undefined>;

function check(ctx: Ctx, guard: Guard): void {
  if (guard.perm) ctx.require(guard.perm);
  if (guard.anyPerm && !guard.anyPerm.some((p) => ctx.has(p))) throw new AppError('FORBIDDEN', 403, { permission: guard.anyPerm[0] as Permission });
}

/** Uç nokta tanımlarını sadeleştirir: doğrulama, yetki, işlem, tekil komut ve olay yayını burada yapılır. */
export class Router {
  readonly #f: FastifyInstance;
  readonly #app: App;
  readonly #context: ContextFactory;
  readonly #prefix: string;
  constructor(f: FastifyInstance, app: App, context: ContextFactory, prefix = '/api') {
    this.#f = f;
    this.#app = app;
    this.#context = context;
    this.#prefix = prefix;
  }
  get app(): App {
    return this.#app;
  }
  get raw(): FastifyInstance {
    return this.#f;
  }

  get<R>(url: string, guard: Guard, handler: Handler<undefined, R>): void {
    this.#f.get(this.#prefix + url, async (req, reply) => {
      const ctx = await this.#context(req, guard);
      check(ctx, guard);
      const out = await handler(ctx, { body: undefined, params: pathParams(req), query: query(req), req, reply });
      return reply.sent ? reply : (out ?? null);
    });
  }
  /** Herkesin aynı sonucu gördüğü, önbellekten verilen görünüm. */
  live<R>(url: string, guard: Guard, view: LiveView<R>): void {
    this.#f.get(this.#prefix + url, async (req, reply) => {
      check(await this.#context(req, guard), guard);
      return reply.type('application/json').send(view.get().json);
    });
  }
  post<S extends ZodType, R>(url: string, guard: Guard, body: S, handler: Handler<z.output<S>, R>): void {
    this.#command('POST', url, guard, body, handler);
  }
  put<S extends ZodType, R>(url: string, guard: Guard, body: S, handler: Handler<z.output<S>, R>): void {
    this.#command('PUT', url, guard, body, handler);
  }
  patch<S extends ZodType, R>(url: string, guard: Guard, body: S, handler: Handler<z.output<S>, R>): void {
    this.#command('PATCH', url, guard, body, handler);
  }
  delete<R>(url: string, guard: Guard, handler: Handler<unknown, R>): void {
    this.#command('DELETE', url, guard, z.unknown(), handler);
  }

  /** Dış cihaz bekleyen işler (yazarkasa, TSE, dosya): işlemi handler kendi açar, tekrarı kendi kimliğiyle engeller. */
  action<S extends ZodType, R>(method: 'POST' | 'PUT', url: string, guard: Guard, body: S, handler: Handler<z.output<S>, Promise<R>>): void {
    this.#f.route({
      method, url: this.#prefix + url, ...(guard.bodyLimit ? { bodyLimit: guard.bodyLimit } : {}),
      handler: async (req, reply) => {
        const ctx = await this.#context(req, guard);
        check(ctx, guard);
        const input = body.parse(req.body ?? {});
        try {
          const out = await handler(ctx, { body: input, params: pathParams(req), query: query(req), req, reply });
          return reply.sent ? reply : (out ?? { ok: true });
        } finally {
          ctx.flush();
        }
      },
    });
  }

  #command<S extends ZodType, R>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, guard: Guard, schema: S, handler: Handler<z.output<S>, R>): void {
    const route = `${method} ${url}`;
    this.#f.route({
      method, url: this.#prefix + url, ...(guard.bodyLimit ? { bodyLimit: guard.bodyLimit } : {}),
      handler: async (req, reply) => {
        const ctx = await this.#context(req, guard);
        const input = schema.parse(req.body ?? {});
        const header = req.headers['x-command-id'];
        const key = typeof header === 'string' && header.length <= 64 ? `${ctx.device?.id ?? 'x'}:${header}` : null;
        const out = await this.#app.commands.run(ctx, () => {
          if (key) {
            const seen = this.#app.db.select().from(idempotency).where(eq(idempotency.key, key)).get();
            if (seen) {
              if (seen.route !== route) throw new AppError('COMMAND_REUSED', 409);
              reply.header('x-replayed', '1');
              return seen.response;
            }
          }
          check(ctx, guard);
          const result = handler(ctx, { body: input, params: pathParams(req), query: query(req), req, reply });
          if (result instanceof Promise) throw new Error(`${route}: komut içinde beklenen iş olamaz`);
          if (key) this.#app.db.insert(idempotency).values({ key, route, response: result ?? null, createdAt: ctx.now }).run();
          return result;
        });
        ctx.flush();
        return out ?? { ok: true };
      },
    });
  }
}

export const zEmpty = z.unknown();
