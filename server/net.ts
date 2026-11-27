// LAN address detection, QR code, and an optional friendly mDNS name.

import { networkInterfaces } from 'node:os';
import { randomInt } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import QRCode from 'qrcode';

const VIRTUAL = /^(lo|docker|br-|veth|virbr|tailscale|tun|tap|wg|zt|vmnet|vboxnet)/i;

/** Best guess at the address phones on the same Wi-Fi can reach. */
export function lanAddress(): string {
  if (process.env.PARTYFOWL_HOST) return process.env.PARTYFOWL_HOST;
  const candidates: { name: string; address: string }[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && !VIRTUAL.test(name)) candidates.push({ name, address: a.address });
    }
  }
  const isPrivate = (ip: string) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  const score = (c: { name: string; address: string }) =>
    (isPrivate(c.address) ? 10 : 0) + (/^(wl|wlan|wifi)/i.test(c.name) ? 2 : 0) + (/^(en|eth)/i.test(c.name) ? 1 : 0);
  candidates.sort((a, b) => score(b) - score(a));
  return candidates[0]?.address ?? '127.0.0.1';
}

/**
 * Did this request arrive through the Cloudflare tunnel (i.e. from the internet)?
 * cloudflared connects from 127.0.0.1, so the socket address can't tell us. It does
 * always add these headers, and a visitor can't remove them. Someone on the LAN could
 * fake them, but that only takes privileges away from themselves.
 */
export function viaTunnel(headers: IncomingHttpHeaders): boolean {
  return !!(headers['cf-connecting-ip'] || headers['cf-ray'] || headers['x-forwarded-for']);
}

/** Who to count failed room-code guesses against. */
export function visitorIp(headers: IncomingHttpHeaders): string {
  const h = headers['cf-connecting-ip'] ?? headers['x-forwarded-for'] ?? 'unknown';
  const ip = String(Array.isArray(h) ? h[0] : h).split(',')[0].trim().toLowerCase();
  // One home or phone gets a whole block of IPv6 addresses; count the block (/64) as one visitor.
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

/**
 * Browsers say which page a request came from. Refuse ones from a different site, so a random
 * web page open on the laptop can't quietly talk to the server on localhost.
 */
export function sameOrigin(headers: IncomingHttpHeaders): boolean {
  const origin = headers.origin;
  if (!origin) return true; // not a browser page (or a plain same-site GET)
  try {
    return new URL(origin).host === headers.host;
  } catch {
    return false;
  }
}

/** Letters that are hard to mix up when read off a TV. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export function roomCode(length = 6): string {
  return Array.from({ length }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
}

/** Start `cloudflared tunnel run <name>`. Returns the process so it can be killed on exit. */
export function startTunnel(name: string): ChildProcess | null {
  let child: ChildProcess;
  try {
    child = spawn('cloudflared', ['tunnel', '--no-autoupdate', 'run', name], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
  child.on('error', (err) => {
    const missing = (err as NodeJS.ErrnoException).code === 'ENOENT';
    console.error(`  [tunnel] ${missing ? 'cloudflared is not installed. See "Play over the internet" in README.md.' : err.message}`);
  });
  child.on('exit', (code) => {
    if (code) console.error(`  [tunnel] cloudflared stopped (exit ${code}). Phones off the Wi-Fi can't join until it's back.`);
  });
  // cloudflared is chatty; only pass on what matters.
  const onOut = (d: Buffer) => {
    for (const line of d.toString().split('\n')) {
      if (/Registered tunnel connection/.test(line)) console.log('  [tunnel] connected to Cloudflare');
      else if (/\bERR\b/.test(line)) console.error(`  [tunnel] ${line.trim()}`);
    }
  };
  child.stdout?.on('data', onOut);
  child.stderr?.on('data', onOut);
  return child;
}

export function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width: 512, color: { dark: '#1a0b2e', light: '#ffffff' } });
}

/**
 * Publish `<name>.local` -> ip via Avahi (Linux). Returns the process so it can be
 * killed on exit, or null if avahi-publish is unavailable. Phones without mDNS
 * support (some Android) still have the QR code / IP URL.
 */
export function publishMdns(name: string, ip: string): Promise<ChildProcess | null> {
  if (process.platform !== 'linux' || process.env.PARTYFOWL_NO_MDNS) return Promise.resolve(null);
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn('avahi-publish', ['-a', '-R', `${name}.local`, ip], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      return resolve(null);
    }
    let settled = false;
    const finish = (v: ChildProcess | null) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    child.on('error', () => finish(null));
    child.on('exit', () => finish(null));
    const onOut = (d: Buffer) => {
      if (/Established/i.test(d.toString())) finish(child);
    };
    child.stdout?.on('data', onOut);
    child.stderr?.on('data', onOut);
    setTimeout(() => finish(child.exitCode === null ? child : null), 3000);
  });
}
