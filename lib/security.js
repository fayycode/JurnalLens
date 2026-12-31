import dns from 'node:dns/promises';
import net from 'node:net';

// Alamat IPv4 yang dibungkus IPv6 (::ffff:127.0.0.1) ikut diperiksa dengan daftar IPv4.
const blocked = new net.BlockList();
for (const [range, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) blocked.addSubnet(range, prefix, 'ipv4');
// ::/96 dan 6to4 bisa membungkus alamat IPv4 internal; tidak ada situs jurnal yang memakainya.
for (const [range, prefix] of [['::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 9], ['ff00::', 8]]) blocked.addSubnet(range, prefix, 'ipv6');

/** NAT64 (64:ff9b::/96) dipakai jaringan yang hanya punya IPv6, jadi yang dinilai alamat IPv4 di dalamnya. */
function unwrapNat64(ip) {
  const [, high, low] = ip.toLowerCase().match(/^64:ff9b::(?:([\da-f]{1,4}):)?([\da-f]{1,4})$/) || [];
  if (!low) return ip;
  const [a, b] = [parseInt(high || '0', 16), parseInt(low, 16)];
  return [a >> 8, a & 255, b >> 8, b & 255].join('.');
}

function isBlockedIp(raw) {
  const ip = unwrapNat64(raw);
  const family = net.isIP(ip);
  return !family || blocked.check(ip, `ipv${family}`);
}

/**
 * Validate a user-supplied URL before making an outbound request (SSRF guard).
 * Allows only public http/https hosts.
 */
export async function validatePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL tidak valid. Pastikan diawali dengan https:// atau http://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol HTTP dan HTTPS yang diperbolehkan.');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new Error('Host lokal/internal tidak diperbolehkan.');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error('Alamat IP privat atau lokal tidak diperbolehkan.');
    }
    return parsed.toString();
  }

  let addresses;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Domain "${hostname}" tidak dapat di-resolve.`);
  }

  if (!addresses.length || addresses.some((entry) => isBlockedIp(entry.address))) {
    throw new Error('Domain mengarah ke alamat IP internal yang diblokir.');
  }

  return parsed.toString();
}
