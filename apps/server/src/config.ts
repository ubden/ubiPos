import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export interface Config {
  version: string;
  dataDir: string;
  /** Göçler ve yazı tipleri; paketlenmiş kurulumda exe'nin yanındadır. */
  resourceDir: string;
  webDir: string;
  menuDir: string;
  host: string;
  port: number;
  /** Misafir menüsü ayrı kapıdan sunulur: tünel açılsa bile personel arayüzü dışarı çıkmaz. */
  guestPort: number;
  /** Güvenli kapılar ayardan açılır; 0 hiç açılmaz, -1 boş bir kapı seçer (test). */
  httpsPort: number;
  guestHttpsPort: number;
  logLevel: string;
  /** Sunucunun kendisi dışındaki bir cihazdan ilk kuruluma izin ver. */
  allowLanSetup: boolean;
}

function defaultDataDir(): string {
  if (process.env.NODE_ENV !== 'production') return resolve(here, '../../../data');
  if (process.platform === 'win32') return join(process.env.ProgramData ?? 'C:\\ProgramData', 'QrAdisyon');
  return join(homedir(), '.qradisyon');
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const bundled = existsSync(join(here, 'migrations'));
  const resourceDir = bundled ? here : resolve(here, '..');
  const env = process.env;
  return {
    version: (JSON.parse(readFileSync(bundled ? join(here, 'package.json') : resolve(here, '../../../package.json'), 'utf8')) as { version: string }).version,
    dataDir: env.QR_DATA_DIR ? resolve(env.QR_DATA_DIR) : defaultDataDir(),
    resourceDir,
    webDir: bundled ? join(here, 'web') : resolve(here, '../../web/dist'),
    menuDir: bundled ? join(here, 'menu') : resolve(here, '../../menu/dist'),
    host: env.QR_HOST ?? '0.0.0.0',
    port: Number(env.QR_PORT ?? 4100),
    guestPort: Number(env.QR_GUEST_PORT ?? 4180),
    httpsPort: Number(env.QR_HTTPS_PORT ?? 4143),
    guestHttpsPort: Number(env.QR_GUEST_HTTPS_PORT ?? 4181),
    logLevel: env.QR_LOG ?? 'warn',
    allowLanSetup: env.QR_ALLOW_LAN_SETUP === '1',
    ...overrides,
  };
}
