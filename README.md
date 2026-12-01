# 🐔 Party Fowl

Homemade party games for the TV. Your laptop is the console, the TV is the screen, and everyone's phone is the controller. No app installs and no accounts. It runs on your Wi-Fi, or [over the internet](#play-over-the-internet) through a tunnel you control.

## Game night

```bash
npm install        # once
npm run party      # builds, starts the server, opens the TV screen
```

1. Plug the laptop into the TV over HDMI and drag the browser window onto it.
2. Click the splash screen. This turns on sound and fullscreen (press **F** to toggle fullscreen).
3. Friends on the **same Wi-Fi** scan the QR code or type the URL shown on the TV. (Phones on cell data? See [Play over the internet](#play-over-the-internet).)
4. The first person to join is the **VIP** 👑. They launch games from their phone, change settings, and use **Skip** and **Home** during a game.

Phones can lock or switch apps without losing their seat. A player shows 💤 on the TV and keeps their spot (and the VIP crown) for **60 seconds**, and the phone reconnects as soon as it's opened again. Anything typed but not sent is submitted automatically when the timer runs out.

The TV lobby doubles as the **launcher**: one tile per game. On the laptop, **← →** choose a game and **Enter** launches it (or click a tile). During a game, **S** skips the current phase and **Esc Esc** returns to the launcher. **M** toggles music, **N** toggles the narrator, **H** switches the host and **O** opens settings. The VIP can change these in the phone settings too.

### The games

| | Game | Players | How it plays |
|---|---|---|---|
| 🥊 | **Cluck Off** | 3–8 | Two players answer the same prompt and everyone else votes for the funnier one. |
| 📖 | **Fake Wiki** | 3–8 | Fill the blank in a weird true fact with a convincing lie, then find the real answer. |
| 🕵️ | **Who Said That** | 3–8 | "Most likely to..." votes about your friends, plus guessing who wrote each personal answer. |
| 📋 | **Survey Us** | 3–8 | Rank your top 5 of 10 choices, then predict the group's top 3 on a game-show board. |
| 🎡 | **Spin Cycle** | 2–8 | Answer trivia (pick one, pick all, closest number, put in order) to win wedges on a giant shared wheel, then flick to spin it. First to 2,500 wins. |
| 🥚 | **Odd One Out** | 4–8 | Everyone shares a secret word except one player, who doesn't know they're the odd one. Give clues, then vote. |
| 🦊 | **Fox in the Coop** | 4–8 | A chicken crew on a space coop, with secret foxes. Your phone (held sideways) is your eyes: walk the ship with a joystick, do tasks, and notice who you see where. The TV shows the ship but never the chickens. Foxes snatch, sneak through vents, and sabotage (lights out, overheat, slammed doors). Report feathers or hit the big red button, then vote someone out the hatch. |
| ⚖️ | **Objection!** | 4–8 | A friend is on trial for an absurd crime. Secret prosecutors and defenders argue, and the jury decides. |
| 🖍️ | **Scribble Relay** | 4–8 | Write, draw, describe, repeat. Watch the chains fall apart; laughs are points. |
| 💡 | **Pitch Meeting** | 3–8 | Draw an invention for a silly problem, pitch it, and get your friends to invest fake money. |
| 👊 | **Phone Brawl** | 3–8 | Four touch minigames: Mash Race, Tug of War, Egg Balance, Quick Peck. |
| 🥚 | **Egg Ball** | 2–8 | Two teams of chickens and a giant egg for a ball. Dash, kick and score; first to 5, or golden goal after 6 minutes. |
| 🏅 | **Barnyard Games** | 1–8 | Four sports played with your phone, everyone at once: Bowling, Mini Golf, Fishing and Home Run Derby. Play them all or pick one. |
| 🪶 | **Flock Off** | 2–8 | A top-down arena brawler. Dash and shove each other off a crumbling floor; last bird standing wins the round, first to 3 takes it. |

**Barnyard Games** works with motion controls (swing your phone) on the HTTPS online address, and with touch controls everywhere else. Each event explains itself on the phone and has a practice swing before it starts:

| Event | Motion | Touch |
|---|---|---|
| 🎳 Bowling | Lean to line up, hold your thumb on the screen to grip, swing underarm, lift your thumb to let go | Slide to line up, flick up the lane |
| ⛳ Mini Golf | Drag to aim, hold the phone upright like a putter and swing gently through | Drag to aim, pull down on the putter and let go |
| 🎣 Fishing | Flick forward to cast, yank up on a bite, make circles to reel | Swipe up to cast, tap on a bite, draw circles to reel |
| ⚾ Home Run Derby | Swing the phone like a bat as the ball reaches you (timing beats power) | Tap BAT as the ball reaches you |

Phone Brawl is touch-only on purpose. Phones only allow motion sensors on HTTPS pages, and Party Fowl runs over plain http on your Wi-Fi (only the online address is HTTPS). Shaking does count as tapping where a phone happens to allow it.

**Flock Off** turns each phone into a controller: drag anywhere on the left half to move, **DASH** rams, and holding **SHOVE** charges a bigger push. Every hit raises a bird's ruffle %, and ruffled birds fly further. Knocked-out players come back as ghosts who can BOO the survivors. Players watch the TV, not their phones. On a computer (for testing), WASD moves, J or Space dashes, K or Shift shoves.

**Egg Ball** uses the same controller: **KICK** (tap to pass, hold for a big shot; it lights up green when the egg is in reach) and **DASH** (smack the egg, or knock an opponent off it). Hard hits crack the egg until it breaks and a chick runs off with the game for a moment. A short-handed team gets faster birds and a smaller goal to defend.

### Practice bots

No friends around? `npm run bots` adds 3 computer players from the laptop (`npm run bots -- 6 hard` for 6 tougher ones; levels are `easy`, `normal`, `hard`). Join from your phone **first** so you're the VIP, then start the bots in a second terminal. They really play Flock Off, Egg Ball, all four Barnyard Games events, Survey Us, Spin Cycle and Fox in the Coop, and just let the timers run in the other games. Ctrl+C removes them.

### Development

```bash
npm run dev        # hot reload for the client, auto restart for the server
npm run typecheck
npm test           # headless checks of game rules (Flock Off's arena)
```

Open `http://localhost:3000/host` for the TV. Phones can join from your phone, or from a desktop browser tab in DevTools device mode. Each tab is a separate player, but use separate browser profiles or incognito windows, because the seat token lives in localStorage.

### Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Server port |
| `PARTYFOWL_HOST` | auto | Force the IP shown in the QR code (if it picks the wrong network) |
| `PARTYFOWL_MDNS_NAME` | `partyfowl` | Friendly `<name>.local` address (Linux with Avahi) |
| `PARTYFOWL_NO_MDNS` | | Skip the `.local` name |
| `PARTYFOWL_NO_AI` | | Turn off AI mode entirely |
| `PARTYFOWL_AI_MODEL` | `haiku` | Model for `claude -p` (fast is better for party pacing) |
| `PARTYFOWL_NO_OPEN` | | Don't open the browser on `npm start` |
| `PARTYFOWL_NO_CHATTERBOX` | | Don't use the GPU voice (hosts set to Chatterbox use Kokoro instead) |
| `PARTYFOWL_PUBLIC_URL` | | Your tunnel's address, e.g. `https://play.example.com` (set in `.env.local`, used by `npm run party:online`) |
| `PARTYFOWL_TUNNEL` | | Name of the cloudflared tunnel to start and stop with the server |

The dev server accepts any hostname (so `partyfowl.local` and the LAN IP work). That's fine on a home network, but don't expose `npm run dev` to the internet.

### Troubleshooting

- **Phones can't connect.** They must be on the same Wi-Fi. Some guest or hotel networks block device-to-device traffic, so use a phone hotspot instead. Fedora Workstation's firewall allows port 3000 by default. On other setups run `sudo firewall-cmd --add-port=3000/tcp`.
- **The `.local` address doesn't work on some Android phones.** Use the QR code. It always uses the IP address.
- **The QR code shows the wrong IP** (VPN, Docker). Set `PARTYFOWL_HOST=192.168.x.x`.

## Play over the internet

By default phones must be on the laptop's Wi-Fi. With a **Cloudflare Tunnel**, phones on cell data or another network can join too, at an address like `https://play.yourdomain.com`.

**How it works.** A small program on the laptop, `cloudflared`, dials *out* to Cloudflare and keeps that connection open. When a phone opens your address, Cloudflare passes the request down that connection to the Party Fowl server. Nothing connects *in* to your home network, so there's no router setup, your home IP address stays private, and Cloudflare provides the HTTPS padlock.

This is for people in the room who are looking at the TV. The TV picture isn't sent to phones.

### One-time setup

You need a domain name whose DNS is run by Cloudflare. Buying one from Cloudflare is the shortest path.

1. **Make a Cloudflare account** at <https://dash.cloudflare.com/sign-up> (free).
2. **Buy a domain.** In the dashboard: *Domain Registration → Register Domains*. Search for a name and check out. Cloudflare sells domains at cost (roughly $10 a year for a `.com`), and a domain bought here is ready for tunnels straight away.
3. **Install cloudflared** on the laptop (Fedora):
   ```bash
   curl -fsSl https://pkg.cloudflare.com/cloudflared.repo | sudo tee /etc/yum.repos.d/cloudflared.repo
   sudo dnf install cloudflared
   cloudflared --version
   ```
4. **Log in.** This opens a browser; pick your domain and approve. It saves a certificate in `~/.cloudflared/cert.pem` that lets this laptop manage tunnels for that domain.
   ```bash
   cloudflared tunnel login
   ```
5. **Create the tunnel.** It prints the tunnel's ID and writes a credentials file, `~/.cloudflared/<ID>.json`. That file is the tunnel's password: keep it out of git and don't share it.
   ```bash
   cloudflared tunnel create partyfowl
   ```
6. **Tell the tunnel where to send visitors.** Create `~/.cloudflared/config.yml` (use your ID, your username and your domain):
   ```yaml
   tunnel: partyfowl
   credentials-file: /home/YOU/.cloudflared/<ID>.json

   ingress:
     - hostname: play.yourdomain.com
       service: http://localhost:3000
     - service: http_status:404
   ```
   `ingress` is a list of rules read top to bottom: requests for `play.yourdomain.com` go to Party Fowl on port 3000, and anything else gets a 404. The last catch-all rule is required.
7. **Point the address at the tunnel.** This creates the DNS record for you (a CNAME from `play.yourdomain.com` to the tunnel):
   ```bash
   cloudflared tunnel route dns partyfowl play.yourdomain.com
   ```
8. **Tell Party Fowl its address.** Copy `.env.example` to `.env.local` and set `PARTYFOWL_PUBLIC_URL=https://play.yourdomain.com`.

### Game night, online

```bash
npm run party:online
```

This builds, starts the server and starts the tunnel (and stops it again on Ctrl+C). The TV now shows your public address, and the QR code works from any network. Test it with your phone's Wi-Fi switched off.

Handy checks: `cloudflared tunnel list` shows your tunnels and whether one is connected, and `cloudflared tunnel info partyfowl` shows its connections.

### What keeps strangers out

Your address is public, so while the server is running anyone could type it in. Party Fowl handles that like this:

- **Room code.** Each launch makes a new 6-letter code, shown on the TV and included in the QR code. Joining over the internet needs it. A visitor gets a handful of wrong guesses, then has to wait. Phones on your Wi-Fi don't need the code.
- **The TV screen stays home.** `/host` (which controls the game and sees every secret) only works on the laptop and your Wi-Fi, never through the tunnel. The same goes for the narrator and the `/voices` and `/record` tools.
- **Only `npm run party:online` goes online.** `npm run party` ignores the tunnel settings and refuses internet visitors, and dev mode (`npm run dev`) refuses them outright because it serves the project's source files.
- The address only works while the server is running. Close it and visitors get a Cloudflare error page.

## Music, hosts and the narrator voice

The TV plays background music that is generated live in the browser, so there are no audio files and it works offline. Each game phase sets a mood (`lobby`, `think`, `tense`, `party`).

### Host personalities

Pick a host in the TV settings (⚙️ or **O**, or press **H** to cycle hosts) or from the VIP's phone. Each host has its own voice, its own lines in every game, its own sound effects and its own "microphone" processing:

| Host | Style |
|---|---|
| 🎤 Hype Host | Big game-show energy: drumrolls, applause, airhorns |
| 🙄 Sarcastic Comedian | Dry and deadpan: rimshots, crickets, sad trombones |
| 🐔 Cartoon Chicken | Unhinged and pitched up: slide whistles, bawks, boings |
| 📻 Smooth Radio DJ | Late-night FM: deep, warm, reverb, record scratches and jingles |
| 🎙️ Your Voice | Lines you recorded yourself (see below), plus a backup voice for everything else |

Settings and voice choices are saved in `data/settings.json`.

### The voice

The narrator is **Kokoro**, a small neural text-to-speech model that runs locally on the CPU in a worker thread. It's offline once downloaded: the model is about 330 MB and downloads to `voices/models/` the first time it's used.

- A short line takes about a second to make.
- Each host's fixed lines are pre-rendered in the background when the server starts and when you switch hosts, so they play instantly.
- Players' answers are rendered as soon as everyone has submitted.
- To pre-render everything, prompts and facts included, for snappier games: `npm run voices:render -- --all` (takes a while; the cache lives in `voices/cache/`).

**Audition voices** at `http://localhost:3000/voices` (on the laptop):
- For each host, choose from 28 Kokoro voices and adjust the speed.
- **Sample** plays that host's script, and **Voice tour** plays one line in every voice.
- **Save** a voice to use it in games.

**Record your own voice** at `http://localhost:3000/record` (on the laptop; browsers only allow the mic on localhost):
- Press **Space** to start or stop recording the highlighted line. It saves and jumps to the next line.
- Recorded lines play instead of the synthetic voice for that host. Lines with player names or answers always use the backup voice.
- The page also records a ~30-second voice sample for the Chatterbox engine (below).
- Only record or clone the voices of people who agreed to it.

If the voice model isn't loaded yet, the TV falls back to the browser's speech voice.

### Chatterbox (optional, GPU)

Chatterbox is a more expressive voice model with an "exaggeration" dial. It runs on the NVIDIA GPU in a Python sidecar and starts only when a host uses it. Setup:

```bash
sudo dnf install uv
npm run voices:chatterbox-setup   # creates voices/.venv and installs chatterbox-tts (~3-5 GB)
```

Then pick "Chatterbox" as the engine for a host on the `/voices` page.

- The sidecar uses about 3.5 GB of GPU memory. It starts when the server boots if any host uses Chatterbox, takes about 20 seconds to warm up, and shuts itself down after 10 idle minutes.
- A line takes about 1–2 seconds.
- Each host's voice comes from a reference clip: your recorded voice sample for "Your Voice", or the host's Kokoro voice otherwise. The **exaggeration** slider sets how theatrical it gets.

## AI mode (optional)

If the `claude` CLI is installed and logged in on the laptop, the VIP can switch on **AI mode** in the lobby. It can also take a theme ("our trip to Florida"). Games then get fresh prompts, and the chicken host gets sassy one-liners. It runs headless `claude -p` on the laptop, so no API key is needed.

In Fake Wiki, AI only powers the host's jokes. The facts are always the hand-checked ones in `content.json`, because a made-up "true" fact would break the game.

Every game must work without AI. Prompts are generated during the intro, and if anything fails or takes too long the game quietly uses its built-in `content.json`.

## Make your own game

A game is a folder in `games/` with 4 files, plus one line in each of the 2 registries:

```
games/my-game/
  types.ts       view shapes shared by server and client
  server.ts      the rules: phases, timers, scoring (runs on the laptop)
  Host.tsx       what the TV shows
  Player.tsx     what each phone shows
  content.json   prompts and other hand-written content
```

Register it in `games/server.ts` and `games/client.ts`, and it shows up on the launcher automatically. Give the definition an `emoji` and an `accent` color for its tile. Any folder in `games/` is a complete example to copy. `games/who-said-that/` is a compact one, and `games/scribble-relay/` shows drawing.

### How it works

The **server owns all the state**. Phones only send actions, and the server decides everything. After every action or timer, the server asks your game for:

- `hostView()`: everything the TV should show.
- `playerView(playerId)`: only what *that* player should see. This is how you keep secrets, like a hidden role or a secret word.

```ts
// games/my-game/server.ts
import type { GameDefinition, GameContext, GameInstance } from '../../server/sdk/types.ts';
import { Collector, shuffle, pick, cleanText } from '../../server/sdk/helpers.ts';

class MyGame implements GameInstance {
  phase = 'intro';
  constructor(private ctx: GameContext) {}

  start() {
    this.ctx.say('Welcome!');                       // mascot speech bubble on the TV
    this.ctx.setTimer(10, () => this.nextPhase());  // countdown shown on the TV and phones
  }
  onAction(playerId: string, action: any) { /* a phone sent something */ }
  hostView() { return { phase: this.phase }; }
  playerView(id: string) { return { screen: 'wait' }; }
  nextPhase() { /* ... */ }
}

const def: GameDefinition = {
  id: 'my-game', name: 'My Game', tagline: 'One line pitch', emoji: '🎲', accent: '#22d3ee',
  minPlayers: 3, maxPlayers: 8,
  create: (ctx) => new MyGame(ctx),
};
export default def;
```

`GameContext` gives you:

| | |
|---|---|
| `players`, `player(id)`, `activeIds()` | The roster (frozen at game start) and who is still in |
| `isConnected(id)`, `isGone(id)` | A locked phone isn't "gone". A phone disconnected for more than 60s is |
| `setTimer(sec, fn)`, `clearTimer()` | One phase timer. The VIP's skip button fires it early |
| `line(key, vars)` | Say a line from your game's `lines.ts` in the current host's personality (preferred over `say`) |
| `cue(cue)` | Punctuate a moment (`reveal`, `sweep`, `lie`, `winner`...) with the host's sound effect |
| `prepare(text)` | Start rendering a line you'll narrate soon, so it plays instantly |
| `say(text)` | The chicken host's speech bubble, also read aloud |
| `narrate(text)` | Read aloud without a bubble (prompts, answers). Queued after `say()` |
| `music(mood)` | Background music mood: `'lobby'`, `'think'`, `'tense'`, `'party'` or `null` |
| `update()` | Push views right away (only needed after async work) |
| `settings`, `ai`, `aiOn` | Room settings and the optional AI (`ai.text()`, `ai.list()`) |
| `end()` | Back to the lobby |

**Real-time games** (see `games/flock-off/`) shouldn't push full views many times a second. Instead:
- phones call `input(data)` (a `PlayerProps` prop) up to ~20 times a second, which arrives in your game's `onInput(playerId, data)` without re-sending any views;
- your game calls `ctx.stream(tvData, perPlayer?)` from its own tick loop, and the TV and phones receive it with `onLive(callback)` (also a prop) outside React state.

Stream packets can be dropped on a slow connection, so always send a whole snapshot, never "what changed". Keep using `hostView()`/`playerView()` for phases and menus.

Shared pieces for real-time games:
- `client/shared/pad.tsx`: the phone controller (joystick plus a hold button and DASH). You choose the labels and meters.
- `shared/pad.ts`: `parsePad()` to validate what phones send, and `pressed()` for button-press counters.
- `client/shared/arena.ts`: TV canvas helpers (`SnapBuffer` for smooth motion between snapshots, `drawChicken`, `label`, `Particles`).

`games/egg-ball/` is the newest example.

`Collector` is the helper for "wait until everyone has submitted, or the timer runs out". It stops waiting on players who have left. Phone and TV components get `view` (whatever your server returned) and, on phones, `send(action)`. Shared pieces:
- `server/sdk/base.ts`: `BaseGame` handles scores, deltas, `scoreRows()` and `endView()`.
- `client/shared/phone.tsx`: `WaitScreen`, `TextPrompt` (with timer and auto-send), `ChoiceList` and `EndScreen`.
- `client/shared/stage.tsx`: `StageBanner`, `Intro` and `PlayerBadge` for the TV.
- `client/shared/draw.tsx`: `DrawPad` for phones and `DrawingView` (with a replay animation) for the TV.

More UI pieces in `client/shared/`: `Chicken`, `PlayerChip`, `TimerRing`, `BigTimer` (TV), `AnswerTimer` and `useBeforeDeadline` (phone auto-submit) in `ui.tsx`, `Scoreboard`, `Podium` and `Waiting` in `scoreboard.tsx`, and sounds in `sound.ts`. On the server, `normalize()` in `server/sdk/helpers.ts` compares typed answers loosely.

## Game ideas backlog

All of the original ideas are built! Add your own: copy a game folder and go. Old list:
Who Said That · Odd One Out · Scribble Relay · Pitch Meeting · Objection! · Survey Us · Phone Brawl
