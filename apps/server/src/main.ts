import { loadConfig } from './config.ts';
import { resetOwnerPin } from './modules/auth/reset.ts';
import { createServer, type Server } from './server.ts';

const config = loadConfig();
if (process.argv[2] === 'yeni-pin') {
  const { name, pin } = await resetOwnerPin(config.dataDir);
  console.log(`${name} için yeni PIN: ${pin}\nGiriş yapınca Ayarlar > Personel bölümünden değiştirin.`);
  process.exit(0);
}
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
