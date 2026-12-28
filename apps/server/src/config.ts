import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export interface Config {
  version: string;
  dataDir: string;
  /** PostgreSQL adresi (`postgres://…`). Boşsa kayıtlar veri klasöründeki SQLite dosyasındadır. */
  databaseUrl: string;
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
  /** Önünde ters vekil (Caddy, Traefik, nginx) varsa ona güven: `1` ya da vekilin adres aralığı. */
  trustProxy: boolean | string;
}

function defaultDataDir(): string {
  if (process.env.NODE_ENV !== 'production') return resolve(here, '../../../data');
  if (process.platform === 'win32') return join(process.env.ProgramData ?? 'C:\\ProgramData', 'ubiPos');
  return join(homedir(), '.ubipos');
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const bundled = existsSync(join(here, 'migrations'));
  const resourceDir = bundled ? here : resolve(here, '..');
  const env = process.env;
  return {
    version: (JSON.parse(readFileSync(bundled ? join(here, 'package.json') : resolve(here, '../../../package.json'), 'utf8')) as { version: string }).version,
    dataDir: env.UBIPOS_DATA_DIR ? resolve(env.UBIPOS_DATA_DIR) : defaultDataDir(),
    databaseUrl: env.UBIPOS_DATABASE_URL ?? '',
    resourceDir,
    webDir: bundled ? join(here, 'web') : resolve(here, '../../web/dist'),
    menuDir: bundled ? join(here, 'menu') : resolve(here, '../../menu/dist'),
    host: env.UBIPOS_HOST ?? '0.0.0.0',
    port: Number(env.UBIPOS_PORT ?? 4100),
    guestPort: Number(env.UBIPOS_GUEST_PORT ?? 4180),
    httpsPort: Number(env.UBIPOS_HTTPS_PORT ?? 4143),
    guestHttpsPort: Number(env.UBIPOS_GUEST_HTTPS_PORT ?? 4181),
    logLevel: env.UBIPOS_LOG ?? 'warn',
    allowLanSetup: env.UBIPOS_ALLOW_LAN_SETUP === '1',
    trustProxy: env.UBIPOS_TRUST_PROXY === '1' || env.UBIPOS_TRUST_PROXY || false,
    ...overrides,
  };
}
