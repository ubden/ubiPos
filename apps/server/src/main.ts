import { loadConfig } from './config.ts';
import { newDevice, resetOwnerPin } from './modules/auth/reset.ts';
import { AppError } from './kernel/errors.ts';
import { createServer, type Server } from './server.ts';

const config = loadConfig();
if (process.argv[2] === 'yeni-pin' || process.argv[2] === 'new-pin') {
  const { name, pin } = await resetOwnerPin(config.dataDir, config.databaseUrl);
  console.log(`${name} için yeni PIN: ${pin}\nGiriş yapınca Ayarlar > Personel bölümünden değiştirin.`);
  process.exit(0);
}
if (process.argv[2] === 'yeni-cihaz' || process.argv[2] === 'new-device') {
  console.log(`Cihaz kodu / device code: ${newDevice(config.dataDir, config.databaseUrl)}\nhttp://localhost:${config.port}/ (10 dk)`);
  process.exit(0);
}
/** Veritabanı sunucusu kapanınca zamanlayıcıdaki iş atlanır ve program açık kalır. Beklenmeyen başka hatada kapanır; hizmet yeniden başlatır. */
const crash = (e: unknown) => {
  if (e instanceof AppError && e.code === 'DATABASE_DOWN') return void console.error('Veritabanına ulaşılamıyor.');
  console.error(e);
  process.exit(1);
};
process.on('uncaughtException', crash).on('unhandledRejection', crash);

let server: Server;
let stopping = false;

async function run(): Promise<void> {
  server = await createServer(config);
  server.app.restart = () => void setTimeout(async () => {
    await server.stop();
    await run();
  }, 300);
  await server.start();
  console.log(`ubiPos ${config.version} hazır: http://localhost:${config.port}`);
}
await run();

const stop = async () => {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(1), 8000).unref();
  await server.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// Windows hizmeti sinyal gönderemez; giriş akışını kapatarak durdurur. Hizmet çökerse de sunucu geride kalmaz.
if (process.env.UBIPOS_STDIN_STOP) process.stdin.on('end', stop).on('error', stop).resume();
