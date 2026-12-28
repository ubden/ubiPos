import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SetupInput } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { loadConfig } from '../src/config.ts';
import { createServer, type Server } from '../src/server.ts';

/** Testler PostgreSQL üzerinde mi çalışıyor? (bkz. `postgres.ts`) */
export const onPostgres = !!process.env.UBIPOS_TEST_POSTGRES;

export interface Client {
  req: <T = any>(method: string, url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: T; headers: Record<string, unknown> }>;
  get: <T = any>(url: string) => Promise<T>;
  post: <T = any>(url: string, body?: unknown, headers?: Record<string, string>) => Promise<T>;
  put: <T = any>(url: string, body?: unknown, headers?: Record<string, string>) => Promise<T>;
  patch: <T = any>(url: string, body?: unknown, headers?: Record<string, string>) => Promise<T>;
  del: <T = any>(url: string) => Promise<T>;
  cookies: Map<string, string>;
}

export function client(server: Server, remoteAddress = '127.0.0.1', host = 'localhost:4100'): Client {
  const cookies = new Map<string, string>();
  const req: Client['req'] = async (method, url, body, headers = {}) => {
    const res = await server.staff.inject({
      method: method as 'GET', url: `/api${url}`, remoteAddress, ...(body === undefined ? {} : { payload: body as object }),
      headers: { host, cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'GET' ? {} : { 'x-command-id': newId() }), ...headers },
    });
    for (const c of res.cookies) c.value ? cookies.set(c.name, c.value) : cookies.delete(c.name);
    return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : (res.rawPayload as any), headers: res.headers };
  };
  const ok = async (method: string, url: string, body?: unknown, headers?: Record<string, string>) => {
    const r = await req(method, url, body, headers);
    if (r.status >= 400) throw new Error(`${method} ${url} → ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  return {
    req, cookies, get: (u) => ok('GET', u), post: (u, b = {}, h) => ok('POST', u, b, h), put: (u, b = {}, h) => ok('PUT', u, b, h), patch: (u, b = {}, h) => ok('PATCH', u, b, h), del: (u) => ok('DELETE', u),
  };
}

export const SETUP: SetupInput = {
  language: 'tr', country: 'TR', venueName: 'Deneme Lokantası', venueType: 'restaurant', ownerName: 'Ayşe', ownerPin: '1234',
  areas: [{ name: 'Salon', tables: 12 }, { name: 'Bahçe', tables: 8 }], sampleMenu: 'restaurant', printer: { name: 'Sanal', kind: 'virtual', address: '', widthDots: 576 },
};

export interface Harness {
  server: Server;
  owner: Client;
  ownerId: string;
  dir: string;
  /** Yeni kişi açar ve ayrı bir cihazdan giriş yapar. */
  staff: (role: string, name: string, pin: string, mode?: 'register' | 'waiter' | 'kitchen' | 'terminal') => Promise<Client & { userId: string }>;
  close: () => Promise<void>;
}

export async function harness(setup: Partial<SetupInput> = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'qr-test-'));
  const server = await createServer(loadConfig({ dataDir: dir, webDir: join(dir, 'yok'), menuDir: join(dir, 'yok'), logLevel: process.env.UBIPOS_TEST_LOG ?? 'error' }));
  await server.staff.ready();
  server.app.printing.start();
  const owner = client(server);
  await owner.post('/auth/self-pair', { name: 'Kasa' });
  const { ownerId } = await owner.post('/setup', { ...SETUP, ...setup });
  await owner.post('/auth/login', { userId: ownerId, pin: setup.ownerPin ?? '1234' });
  return {
    server, owner, ownerId, dir,
    staff: async (role, name, pin, mode = 'waiter') => {
      const id = newId();
      await owner.put(`/users/${id}`, { name, color: '#0f8b8d', roleId: `role-${role}`, pin });
      const { code } = await owner.post('/devices/pairings', { name: `${name} cihazı`, mode });
      const c = client(server, '192.168.1.77', '192.168.1.10:4100');
      await c.post('/auth/pair', { code });
      await c.post('/auth/login', { userId: id, pin });
      return Object.assign(c, { userId: id });
    },
    close: async () => {
      await server.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
