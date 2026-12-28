import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  /** Arşiv içindeki yol; klasör ayracı `/`. */
  name: string;
  data: Buffer | string;
}

/** MS-DOS tarih biçimi: iki saniyelik çözünürlük, 1980 öncesi yok. */
function dosTime(at: Date): { time: number; date: number } {
  const year = Math.max(1980, at.getFullYear());
  return { time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1), date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate() };
}

/** Küçük ZIP yazıcı: sıkıştırma node:zlib ile, adlar UTF-8. ZIP64 yoktur; toplam 4 GB'ı ve 65535 dosyayı aşamaz. */
export function zip(entries: readonly ZipEntry[], at = new Date()): Buffer {
  if (entries.length > 0xffff) throw new RangeError('zip: too many entries');
  const { time, date } = dosTime(at);
  const body: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = typeof e.data === 'string' ? Buffer.from(e.data, 'utf8') : e.data;
    const packed = deflateRawSync(raw);
    const stored = packed.length >= raw.length;
    const data = stored ? raw : packed;
    // Yerel ve merkezi başlıkta aynı olan 26 bayt.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(raw), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, name, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, name]));
    body.push(local);
    offset += local.length;
    if (offset > 0xffffffff) throw new RangeError('zip: too large');
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, dir, end]);
}
