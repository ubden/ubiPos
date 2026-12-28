import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'auto';
const media = matchMedia('(prefers-color-scheme: dark)');
export const useTheme = create<{ theme: Theme }>(() => ({ theme: (localStorage.getItem('qa-theme') as Theme | null) ?? 'light' }));
export function applyTheme(): void {
  const { theme } = useTheme.getState();
  const dark = theme === 'dark' || (theme === 'auto' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
export function setTheme(theme: Theme): void {
  localStorage.setItem('qa-theme', theme);
  useTheme.setState({ theme });
  applyTheme();
}
media.addEventListener('change', applyTheme);
