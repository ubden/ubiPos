import { networkInterfaces } from 'node:os';

/** Sanal ağ kartları (Hyper-V, Docker, VPN) sona atılır; telefonlar onlara ulaşamaz. */
const VIRTUAL = /vethernet|virtual|vmware|docker|wsl|vpn|tailscale|zerotier|hamachi|loopback|bluetooth|^(br-|veth|utun|tun)/i;
export interface LanAddress { address: string; name: string }

/**
 * Aynı ağdaki telefonların bu bilgisayara ulaşacağı adresler; en olası olan başta.
 * Docker'da program yalnız kapsayıcının iç adresini görür: bilgisayarınki UBIPOS_LAN_ADDRESS ile verilir. Boş verilmişse adres bilinmiyordur.
 */
export function lanInterfaces(): LanAddress[] {
  const given = process.env.UBIPOS_LAN_ADDRESS;
  if (given !== undefined) return given.split(',').map((a) => a.trim()).filter(Boolean).map((address) => ({ address, name: 'LAN' }));
  const rank = (a: LanAddress) => (VIRTUAL.test(a.name) ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2);
  return Object.entries(networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => ({ address: i.address, name })))
    .sort((a, b) => rank(a) - rank(b));
}
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** Yalnız özel ağ adresleri: genel adres sertifikaya ve ekrana yazılmaz. */
export const lanAddresses = (): string[] => lanInterfaces().map((a) => a.address).filter((a) => process.env.UBIPOS_LAN_ADDRESS !== undefined || PRIVATE.test(a));
