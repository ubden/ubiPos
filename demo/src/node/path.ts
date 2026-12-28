const tidy = (p: string): string => {
  const out: string[] = [];
  for (const x of p.replaceAll('\\', '/').split('/')) {
    if (x === '..') out.pop();
    else if (x && x !== '.') out.push(x);
  }
  return (p.startsWith('/') ? '/' : '') + out.join('/');
};
export const join = (...parts: string[]): string => tidy(parts.filter(Boolean).join('/'));
export const resolve = (...parts: string[]): string => tidy(parts.reduce((a, b) => (b.startsWith('/') ? b : `${a}/${b}`), '/'));
export const dirname = (p: string): string => p.replace(/\/[^/]*$/, '') || '/';
export const basename = (p: string, end = ''): string => (p.split('/').at(-1) ?? '').replace(new RegExp(`${end.replaceAll('.', '\\.')}$`), '');
export const extname = (p: string): string => /\.[^./]*$/.exec(p)?.[0] ?? '';
export const isAbsolute = (p: string): boolean => p.startsWith('/');
export const sep = '/';
export default { join, resolve, dirname, basename, extname, isAbsolute, sep };
