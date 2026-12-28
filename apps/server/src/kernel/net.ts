import { networkInterfaces } from 'node:os';

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** Sanal ağ kartları (Hyper-V, Docker, VPN) sona atılır; telefonlar onlara ulaşamaz. */
const VIRTUAL = /vethernet|virtual|docker|wsl|vpn|tailscale|zerotier|hamachi|loopback/i;

/** Aynı ağdaki telefonların bu bilgisayara ulaşacağı adresler; en olası olan başta. */
export function lanAddresses(): string[] {
  return Object.entries(networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((n) => n.family === 'IPv4' && !n.internal && PRIVATE.test(n.address)).map((n) => ({ address: n.address, rank: (VIRTUAL.test(name) ? 10 : 0) + (n.address.startsWith('192.168.') ? 0 : n.address.startsWith('10.') ? 1 : 2) })))
    .sort((a, b) => a.rank - b.rank).map((x) => x.address);
}
