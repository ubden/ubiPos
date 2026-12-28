/** Ses dosyası gerekmez: kısa tonlar tarayıcıda üretilir. İlk dokunuştan sonra çalabilir. */
let ctx: AudioContext | null = null;
export function unlockSound(): void {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}
const PATTERNS = {
  order: [[880, 0, 0.12], [1175, 0.14, 0.2]],
  ready: [[659, 0, 0.12], [784, 0.13, 0.12], [1047, 0.26, 0.25]],
  call: [[988, 0, 0.18], [784, 0.2, 0.3], [988, 0.6, 0.18], [784, 0.8, 0.3]],
  error: [[220, 0, 0.3]],
} as const;
export function play(name: keyof typeof PATTERNS, volume = 0.35): void {
  if (ctx?.state !== 'running' || localStorage.getItem('qa-mute') === 'true') return;
  for (const [freq, at, len] of PATTERNS[name]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = freq;
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + len + 0.02);
  }
}
export const buzz = (pattern: number | number[] = 200) => void navigator.vibrate?.(pattern);
