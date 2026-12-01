// Party Fowl server: serves the web app, runs the room, prints how to join.

import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Server } from 'socket.io';
import { Ai } from './ai.ts';
import { lanAddress, publishMdns, qrDataUrl, roomCode, sameOrigin, startTunnel, viaTunnel } from './net.ts';
import { Room } from './rooms.ts';
import { serverGames } from '../games/server.ts';
import { apiHandler, isApiRequest } from './api.ts';
import { Store } from './store.ts';
import { VoiceService } from './voice/index.ts';
import { Chatterbox } from './voice/chatterbox.ts';

const PORT = Number(process.env.PORT) || 3000;
const PROD = process.env.NODE_ENV === 'production';
const MDNS_NAME = process.env.PARTYFOWL_MDNS_NAME || 'partyfowl';
/** Public address of the Cloudflare tunnel, e.g. https://play.example.com. Unset = same Wi-Fi only. */
const PUBLIC_URL = (process.env.PARTYFOWL_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
/** Name of the cloudflared tunnel to start alongside the server (optional; you can also run it yourself). */
const TUNNEL = (process.env.PARTYFOWL_TUNNEL ?? '').trim();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  if (process.env.PARTYFOWL_ONLINE && !PUBLIC_URL) {
    console.error('\n  Playing online needs PARTYFOWL_PUBLIC_URL (e.g. https://play.example.com) in .env.local.\n  See "Play over the internet" in README.md.\n');
    process.exit(1);
  }
  if (PUBLIC_URL && !/^https:\/\/[^/]+$/.test(PUBLIC_URL)) {
    console.error(`\n  PARTYFOWL_PUBLIC_URL should look like https://play.example.com (got "${PUBLIC_URL}").\n`);
    process.exit(1);
  }
  // Dev mode serves the whole project folder, so it never goes on the internet.
  const online = PROD && !!PUBLIC_URL;
  if (!PROD && (PUBLIC_URL || TUNNEL)) {
    console.warn('\n  Dev mode stays on your Wi-Fi: ignoring the tunnel settings. Use `npm run party:online` to play online.\n');
  }

  const httpServer = http.createServer();

  // Narrator audio + voice/recording APIs.
  let room: Room | null = null;
  httpServer.on(
    'request',
    apiHandler({
      voice,
      store,
      games: serverGames,
      engines: () => (chatterbox.installed ? ['kokoro', 'chatterbox', 'browser'] : ['kokoro', 'browser']),
      onVoicesChanged: (host) => {
        if (store.voice(host).engine === 'chatterbox') chatterbox.preload();
        room?.refresh();
        room?.warmHost(host); // re-prepare that host's lines in the new voice
      },
    }),
  );

  // The web app's request handler must be attached BEFORE socket.io, which
  // forwards non-/socket.io requests to listeners that already exist.
  if (PROD) {
    const sirv = (await import('sirv')).default;
    const serve = sirv(path.join(root, 'dist'), { single: true, etag: true });
    httpServer.on('request', (req, res) => {
      if (req.url?.startsWith('/socket.io/') || isApiRequest(req.url)) return;
      if (!online && viaTunnel(req.headers)) return void res.writeHead(403).end('This party is not open to the internet.');
      serve(req, res);
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      root,
      appType: 'spa',
      // allowedHosts: phones reach us by LAN IP or partyfowl.local, not localhost.
      server: { middlewareMode: true, hmr: { server: httpServer }, allowedHosts: true },
    });
    httpServer.on('request', (req, res) => {
      if (req.url?.startsWith('/socket.io/') || isApiRequest(req.url)) return;
      if (viaTunnel(req.headers)) return void res.writeHead(403).end('Dev mode is not available over the internet.');
      vite.middlewares(req, res);
    });
  }

  const io = new Server(httpServer, {
    destroyUpgrade: PROD, // in dev, Vite's hot-reload socket shares this server
    cors: { origin: false },
    maxHttpBufferSize: 250_000, // the biggest real message is a drawing, about 100 KB
    // Phones drop connections silently (screen dims, Wi-Fi hops). Notice within ~18s, not 45s,
    // so the phone shows "Reconnecting..." and catches up instead of sitting on an old screen.
    pingInterval: 10_000,
    pingTimeout: 8_000,
    allowRequest: (req, cb) => cb(null, sameOrigin(req.headers)),
  });

  const ip = lanAddress();
  const lanUrl = `http://${ip}:${PORT}`;
  // Online: phones anywhere use the public address plus a fresh room code (baked into the QR).
  const code = online ? roomCode() : null;
  const joinUrl = online ? PUBLIC_URL : lanUrl;
  const [qr, aiOk, mdns] = await Promise.all([
    qrDataUrl(code ? `${joinUrl}/?c=${code}` : joinUrl),
    ai.detect(),
    publishMdns(MDNS_NAME, ip),
  ]);
  const altUrl = online ? lanUrl : mdns ? `http://${MDNS_NAME}.local:${PORT}` : null;

  room = new Room(serverGames, ai, { joinUrl, altUrl, qr, code }, store, voice, { allowTunnel: online });
  room.attach(io);
  const tunnel = online && TUNNEL ? startTunnel(TUNNEL) : null;

  // Load the neural voice in the background (~30s); the TV uses browser speech until then.
  void voice.kokoro.load().then(() => {
    room?.refresh();
    room?.warmHost();
  });
  // If any host is set to Chatterbox, start its GPU sidecar now so the first game line isn't slow.
  if (Object.values(store.allVoices()).some((v) => v.engine === 'chatterbox')) chatterbox.preload();

  httpServer.listen(PORT, '0.0.0.0', () => {
    const tv = `http://localhost:${PORT}/host`;
    console.log(`
  🐔  PARTY FOWL is running ${PROD ? '' : '(dev mode)'}

  TV screen:     ${tv}
  Phones join:   ${joinUrl}${code ? `   (room code ${code}, it's in the QR)` : ''}${altUrl ? `\n                 ${altUrl}${online ? '   (same Wi-Fi)' : ''}` : ''}${
      online && !TUNNEL ? '\n  Tunnel:        not started by Party Fowl. Run `cloudflared tunnel run <name>` in another terminal.' : ''
    }
  AI mode:       ${aiOk ? 'available (claude CLI found)' : 'off (claude CLI not found), using built-in prompts'}
  Narrator:      ${store.settings().host} host, Kokoro voice loading... (tune voices at http://localhost:${PORT}/voices)
`);
    if (PROD && !process.env.PARTYFOWL_NO_OPEN) {
      spawn('xdg-open', [tv], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    }
  });

  const shutdown = () => {
    mdns?.kill();
    tunnel?.kill();
    chatterbox.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const ai = new Ai();
const store = new Store(root);
const voice = new VoiceService(root, (host) => store.voice(host));
const chatterbox = new Chatterbox(root, voice);
voice.extraEngines.chatterbox = (text, v, host, priority) =>
  chatterbox.installed ? chatterbox.synth(text, v, host, priority) : Promise.resolve(null);
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
