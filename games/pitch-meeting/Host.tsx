import type { HostProps } from '../client.ts';
import { DrawingView } from '../../client/shared/draw.tsx';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro, PlayerBadge, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import type { HostView, Pitch } from './types.ts';

export function PitchMeetingHost({ view, game }: HostProps<HostView>) {
  const kicker = `Round ${view.round} of ${view.totalRounds} · $${view.budget.toLocaleString()} each to invest`;
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['PITCH', 'MEETING']}
          accent="#e85d04"
          rules={[
            <>You get a problem. <em>Draw an invention</em> that solves it, then give it a name and a slogan.</>,
            <>Each invention is presented on the TV. Pitch it out loud!</>,
            <>Everyone splits their fake money between the other pitches. Money raised = points!</>,
          ]}
        />
      );
    case 'create':
      return <StageBanner kicker={kicker} title="Invent something!" sub="Draw it, name it, write a slogan" deadline={game.deadline} waitingOn={view.waitingOn} />;
    case 'present': {
      const p = view.pitches[0];
      return (
        <div className="stage">
          <p className="kicker">
            Pitch {view.presentIndex} · the problem: “{p?.problem}”
          </p>
          {p && <PitchCard pitch={p} big />}
        </div>
      );
    }
    case 'invest':
    case 'results':
      return (
        <div className="stage">
          <p className="kicker">{view.phase === 'invest' ? 'Invest on your phone!' : 'Money raised'}</p>
          <div className={`pm-grid n${Math.min(view.pitches.length, 8)}`}>
            {view.pitches.map((p, i) => (
              <PitchCard key={p.id} pitch={p} rank={view.phase === 'results' ? i + 1 : undefined} />
            ))}
          </div>
          {view.phase === 'invest' && <StageBanner waitingOn={view.waitingOn} />}
        </div>
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker="After round 1" title="Net Worth" />;
    case 'end':
      return <Podium rows={view.scores} title={['TOP', 'TYCOON']} />;
  }
}

function PitchCard({ pitch, big = false, rank }: { pitch: Pitch; big?: boolean; rank?: number }) {
  return (
    <div className={`pm-card ${big ? 'big' : ''} ${rank === 1 ? 'winner' : ''}`}>
      <DrawingView drawing={pitch.drawing} replayMs={big ? 3500 : 0} className="pm-drawing" />
      <div className="pm-info">
        <h2>{pitch.name}</h2>
        <p className="pm-slogan">“{pitch.slogan}”</p>
        {big ? (
          <PlayerBadge who={pitch.inventor} size={56} />
        ) : (
          <div className="pm-meta">
            <Chicken color={pitch.inventor.color} size={28} />
            <span>{pitch.inventor.name}</span>
            {pitch.raised !== undefined && <b className="pm-raised">${pitch.raised.toLocaleString()}</b>}
          </div>
        )}
        {pitch.investors && pitch.investors.length > 0 && (
          <div className="pm-investors">
            {pitch.investors.map((w) => (
              <Chicken key={w.id} color={w.color} size={22} className="pop-in" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
