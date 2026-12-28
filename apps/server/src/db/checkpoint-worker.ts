import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';

/** Ara dosyadaki (WAL) kayıtları asıl veritabanına ayrı iş parçacığında taşır; satış komutları bu sırada beklemez. */
const db = new Database(workerData as string, { fileMustExist: true });
let version = -1;
const timer = setInterval(() => {
  const now = db.pragma('data_version', { simple: true }) as number;
  if (now === version) return;
  version = now;
  db.pragma('wal_checkpoint(PASSIVE)');
}, 5000);
parentPort?.on('message', () => {
  clearInterval(timer);
  db.close();
  parentPort?.close();
});
