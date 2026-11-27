import type { HostProps } from '../client.ts';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro, PlayerBadge } from '../../client/shared/stage.tsx';
import { Chicken, secondsLeft, useTick } from '../../client/shared/ui.tsx';
import type { HostView, Mini } from './types.ts';

const TITLES: Record<Mini, [string, string, string]> = {
  race: ['MASH', 'RACE', 'Tap as fast as you can to run your chicken to the finish line!'],
  tug: ['TUG OF', 'WAR', 'Two teams. Mash to pull the rope to your side!'],
  egg: ['EGG', 'BALANCE', 'Your egg drifts away. Drag it back to keep it in the circle!'],
  peck: ['QUICK', 'PECK', 'Wait for green... then tap! Tapping early costs you. 3 rounds.'],
};

export function PhoneBrawlHost({ view, game }: HostProps<HostView>) {
  const kicker = `Minigame ${view.miniIndex} of ${view.miniCount}`;
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['PHONE', 'BRAWL']}
          accent="#ef233c"
          rules={[<>Four lightning-fast minigames, played on your phone.</>, <>Mash, pull, balance and peck.</>, <>Points for every placement. Thumbs ready!</>]}
        />
      );
    case 'howto': {
      const [a, b, how] = TITLES[view.mini];
      return (
        <div className="stage">
          <p className="kicker">{kicker}</p>
          <h1 className="game-intro-title" style={{ ['--accent' as string]: '#ef233c' }}>
            {a} <span>{b}</span>
          </h1>
          <p className="stage-title">{how}</p>
          {view.mini === 'tug' && <TugTeams view={view} />}
        </div>
      );
    }
    case 'countdown':
      return <Countdown deadline={game.deadline} />;
    case 'play':
      return (
        <div className="stage pb-play">
          <p className="kicker">
            {kicker} · {TITLES[view.mini][0]} {TITLES[view.mini][1]}
          </p>
          {view.mini === 'race' && <Race view={view} />}
          {view.mini === 'tug' && <Tug view={view} />}
          {view.mini === 'egg' && <Eggs view={view} />}
          {view.mini === 'peck' && <Peck view={view} />}
        </div>
      );
    case 'results':
      return (
        <div className="stage">
          <p className="kicker">
            {kicker} · {TITLES[view.mini][0]} {TITLES[view.mini][1]} results
          </p>
          <ol className="pb-results">
            {view.results.map((r, i) => (
              <li key={r.who.id} style={{ animationDelay: `${i * 80}ms` }}>
                <PlayerBadge who={r.who} size={44} />
                <span className="pb-label">{r.label}</span>
                <b>+{r.points}</b>
              </li>
            ))}
          </ol>
        </div>
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker="Halftime" title="Brawl Standings" />;
    case 'end':
      return <Podium rows={view.scores} title={['BRAWL', 'CHAMP']} />;
  }
}

function Countdown({ deadline }: { deadline: number | null }) {
  useTick(100);
  const s = secondsLeft(deadline);
  return (
    <div className="stage">
      <div className="pb-countdown" key={s ?? 0}>
        {s ? s : 'GO!'}
      </div>
    </div>
  );
}

function Race({ view }: { view: HostView }) {
  return (
    <div className="pb-track">
      {view.racers.map((r) => (
        <div key={r.who.id} className="pb-lane">
          <span className="pb-lane-name">{r.who.name}</span>
          <div className="pb-lane-track">
            <div className="pb-runner" style={{ left: `${Math.min(1, r.progress) * 92}%` }}>
              <Chicken color={r.who.color} size={56} className={r.place ? '' : 'bob'} />
              {r.place && <span className="pb-place">#{r.place}</span>}
            </div>
          </div>
          <span className="pb-finish">🏁</span>
        </div>
      ))}
    </div>
  );
}

function TugTeams({ view }: { view: HostView }) {
  return (
    <div className="pb-teams">
      {view.teams.map((team, i) => (
        <div key={i} className={`pb-team t${i}`}>
          <h3>Team {i === 0 ? 'Left' : 'Right'}</h3>
          <div className="chips">
            {team.map((w) => (
              <span key={w.id} className="chip">
                <Chicken color={w.color} size={28} /> {w.name}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Tug({ view }: { view: HostView }) {
  return (
    <div className="pb-tug">
      <div className="pb-rope">
        <div className="pb-rope-zone left" />
        <div className="pb-rope-zone right" />
        <div className="pb-knot" style={{ left: `${50 + view.rope * 45}%` }} />
      </div>
      <TugTeams view={view} />
    </div>
  );
}

function Eggs({ view }: { view: HostView }) {
  return (
    <div className={`pb-eggs n${Math.min(view.eggs.length, 8)}`}>
      {view.eggs.map((e) => {
        const inside = e.x * e.x + e.y * e.y < 1;
        return (
          <div key={e.who.id} className="pb-egg-cell">
            <div className={`pb-egg-ring ${inside ? 'in' : 'out'}`}>
              <span className="pb-egg" style={{ left: `${50 + (e.x / 1.6) * 50}%`, top: `${50 + (e.y / 1.6) * 50}%` }}>
                🥚
              </span>
            </div>
            <div className="pb-egg-name">
              <Chicken color={e.who.color} size={28} /> {e.who.name} · {e.balanced.toFixed(1)}s
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Peck({ view }: { view: HostView }) {
  return (
    <div className="pb-peck-wrap">
      <div className={`pb-peck ${view.peckState}`}>
        {view.peckState === 'wait' ? 'WAIT...' : view.peckState === 'go' ? 'PECK!' : `Round ${view.peckRound} done`}
      </div>
      <div className="pb-peck-rows">
        {view.peckRows.map((r) => (
          <span key={r.who.id} className={`chip ${r.early ? 'early' : ''}`}>
            <Chicken color={r.who.color} size={26} /> {r.who.name}: {r.early ? 'too early!' : r.ms !== null ? `${r.ms} ms` : '…'}
          </span>
        ))}
      </div>
    </div>
  );
}
