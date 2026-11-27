// Pre-render narrator audio into voices/cache so it plays instantly in games.
//   npm run voices:render              -> every host's fixed lines
//   npm run voices:render -- --all     -> also every Cluck Off prompt and Fake Wiki fact
//   npm run voices:render -- --host=dj -> just one host

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOSTS, type HostId } from '../../shared/hosts.ts';
import { serverGames } from '../../games/server.ts';
import cluckContent from '../../games/cluck-off/content.json' with { type: 'json' };
import wikiContent from '../../games/fake-wiki/content.json' with { type: 'json' };
import { Store } from '../store.ts';
import { VoiceService } from './index.ts';
import { fixedLines } from './lines.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const all = args.includes('--all');
const only = args.find((a) => a.startsWith('--host='))?.slice(7) as HostId | undefined;

const store = new Store(root);
const voice = new VoiceService(root, (h) => store.voice(h));
await voice.kokoro.load();

for (const host of HOSTS.filter((h) => !only || h.id === only)) {
  const texts = [...fixedLines(host.id, serverGames).map((l) => l.text), ...host.sample];
  if (all) {
    texts.push(...cluckContent.prompts, ...cluckContent.spicy);
    texts.push(...wikiContent.facts.map((f) => `${f.topic}. ${f.text}`));
  }
  const t = Date.now();
  const made = await voice.prerender(host.id, texts, (done, total) => {
    if (done % 10 === 0 || done === total) process.stdout.write(`\r${host.emoji} ${host.name}: ${done}/${total}`);
  });
  console.log(`  (${made} new, ${((Date.now() - t) / 1000).toFixed(0)}s)`);
}
process.exit(0);
