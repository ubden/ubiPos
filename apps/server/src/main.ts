import { loadConfig } from './config.ts';
import { createServer, type Server } from './server.ts';

const config = loadConfig();
let server: Server;
let stopping = false;

async function run(): Promise<void> {
  server = await createServer(config);
  server.app.restart = () => void setTimeout(async () => {
    await server.stop();
    await run();
  }, 300);
  await server.start();
  console.log(`QrAdisyon ${config.version} hazır: http://localhost:${config.port}`);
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
