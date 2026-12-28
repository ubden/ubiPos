/** Tarayıcıda olmayan bir iş istendi: ağ, dosya klasörü, yazıcı. Ekranda "kurulu programda çalışır" yazısı çıkar. */
export const NOT_HERE = 'BROWSER_DEMO';
export const notHere = (): Error => Object.assign(new Error(NOT_HERE), { code: NOT_HERE });
export const refuse = (): never => {
  throw notHere();
};
export const reject = (): Promise<never> => Promise.reject(notHere());
