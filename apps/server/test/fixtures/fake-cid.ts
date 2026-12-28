/** cid.dll yüklemeden sürecin davranışını taklit eder: hazır olur, bir arama bildirir ve çöker. */
import type { CidMessage } from '../../src/integrations/callerid/cidshow.ts';

const send = (m: CidMessage) => void process.send?.(m);
send({ t: 'ready' });
send({ t: 'signal', model: 'CID-FAKE', serial: 'A1' });
send({ t: 'call', serial: 'A1', line: '2', phone: '05321112233', at: '28.12 15:00', other: '' });
setTimeout(() => process.exit(3), 60);
