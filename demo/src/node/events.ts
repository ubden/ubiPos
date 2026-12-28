type Fn = (...a: any[]) => void;
/** Programın kullandığı kadarıyla olay dağıtıcısı. */
export class EventEmitter {
  #all = new Map<string, Fn[]>();
  on(name: string, fn: Fn): this {
    this.#all.set(name, [...(this.#all.get(name) ?? []), fn]);
    return this;
  }
  once(name: string, fn: Fn): this {
    const one: Fn = (...a) => {
      this.off(name, one);
      fn(...a);
    };
    return this.on(name, one);
  }
  off(name: string, fn: Fn): this {
    this.#all.set(name, (this.#all.get(name) ?? []).filter((x) => x !== fn));
    return this;
  }
  emit(name: string, ...a: unknown[]): boolean {
    const list = this.#all.get(name) ?? [];
    for (const fn of list) fn(...a);
    return list.length > 0;
  }
  removeAllListeners(): this {
    this.#all.clear();
    return this;
  }
}
export default EventEmitter;
