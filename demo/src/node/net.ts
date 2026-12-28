/** Ağ yoktur: yazıcıya, santrale ya da posta sunucusuna bağlanan iş "ulaşılamadı" yanıtını alır. */
import { notHere, refuse } from '../not-here.ts';
import { EventEmitter } from './events.ts';

export class Socket extends EventEmitter {
  destroyed = false;
  connect(): this {
    setTimeout(() => this.emit('error', Object.assign(notHere(), { code: 'ECONNREFUSED' })), 50);
    return this;
  }
  setTimeout(): this {
    return this;
  }
  setNoDelay(): this {
    return this;
  }
  setKeepAlive(): this {
    return this;
  }
  write(): boolean {
    return false;
  }
  end(): this {
    return this;
  }
  destroy(): this {
    this.destroyed = true;
    return this;
  }
  unref(): this {
    return this;
  }
}
/** `node:net`, `node:tls`, `node:http`, `node:https` */
export const connect = (): Socket => new Socket().connect();
export const createServer = refuse;
export const createSecureContext = refuse;
export const request = refuse;
export default { Socket, connect, createServer, request };
