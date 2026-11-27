import type { HostProps } from '../client.ts';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro, PlayerBadge, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import type { HostView, Statement } from './types.ts';

const SIDE_LABEL = { prosecution: 'Prosecution', defense: 'Defense', defendant: 'Defendant' } as const;

export function ObjectionHost({ view, game }: HostProps<HostView>) {
  const kicker = `Case ${view.round} of ${view.totalRounds}`;
  const caseTitle = view.defendant && (
    <div className="ob-case">
      <PlayerBadge who={view.defendant} size={110} />
      <div>
        <p className="ob-vs">The People vs. {view.defendant.name}</p>
        <p className="ob-crime">charged with {view.crime}</p>
      </div>
    </div>
  );
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['OBJECTION', '!']}
          accent="#c98b4a"
          rules={[
            <>One player goes on trial for a ridiculous crime.</>,
            <>Everyone else is secretly a <em>prosecutor</em> or a <em>defense attorney</em>. Write your argument!</>,
            <>The jury votes GUILTY or NOT GUILTY, and picks the best line.</>,
          ]}
        />
      );
    case 'charges':
      return (
        <div className="stage">
          <p className="kicker">{kicker} · Order in the court! 🔨</p>
          {caseTitle}
          <p className="muted">Check your phone for your role.</p>
        </div>
      );
    case 'write':
      return (
        <div className="stage">
          <p className="kicker">{kicker} · Prepare your case</p>
          {caseTitle}
          <div className="ob-teams">
            <Team label="Prosecution" whos={view.prosecution} cls="pros" />
            <Team label="Defense" whos={view.defense} cls="def" />
          </div>
          <StageBanner deadline={game.deadline} waitingOn={view.waitingOn} />
        </div>
      );
    case 'trial':
    case 'verdict':
    case 'ruling':
      return (
        <div className="stage">
          <p className="kicker">
            {kicker} · {view.phase === 'trial' ? 'The trial' : view.phase === 'verdict' ? 'The jury is voting...' : 'The verdict'}
          </p>
          {view.phase === 'ruling' ? (
            <div className={`ob-ruling ${view.guilty ? 'guilty' : 'innocent'}`}>
              <span className="ob-stamp">{view.guilty ? 'GUILTY' : 'NOT GUILTY'}</span>
              <p>
                {view.guiltyVotes} guilty · {view.innocentVotes} not guilty
              </p>
            </div>
          ) : (
            caseTitle
          )}
          <div className="ob-statements">
            {view.statements.map((s) => (
              <StatementCard key={s.id} s={s} current={view.current === s.id} showVotes={view.phase === 'ruling'} />
            ))}
          </div>
          {view.phase === 'verdict' && <StageBanner waitingOn={view.waitingOn} />}
        </div>
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker={`After case ${view.round}`} title="Top Lawyers" />;
    case 'end':
      return <Podium rows={view.scores} title={['CASE', 'CLOSED']} />;
  }
}

function Team({ label, whos, cls }: { label: string; whos: { id: string; name: string; color: string }[]; cls: string }) {
  return (
    <div className={`ob-team ${cls}`}>
      <h3>{label}</h3>
      <div className="chips">
        {whos.map((w) => (
          <span key={w.id} className="chip">
            <Chicken color={w.color} size={28} /> {w.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function StatementCard({ s, current, showVotes }: { s: Statement; current: boolean; showVotes: boolean }) {
  return (
    <div className={`ob-statement ${s.side} ${current ? 'current' : ''}`}>
      <div className="ob-side">
        <Chicken color={s.author.color} size={36} />
        <span>
          {SIDE_LABEL[s.side]} · {s.author.name}
        </span>
      </div>
      <p>“{s.text}”</p>
      {showVotes && !!s.bestVotes && <span className="ob-best">⭐ {s.bestVotes}</span>}
    </div>
  );
}
