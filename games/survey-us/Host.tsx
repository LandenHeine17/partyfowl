import type { HostProps } from '../client.ts';
import { Podium } from '../../client/shared/scoreboard.tsx';
import { Intro, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import { EXACT_BONUS, IN_TOP, PREDICT, RANK } from './rules.ts';
import type { HostView } from './types.ts';

export function SurveyUsHost({ view, game }: HostProps<HostView>) {
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['SURVEY', 'US']}
          accent="#ff9f1c"
          rules={[
            <>
              On your phone, <em>rank your top {RANK}</em> of 10 choices for 3 survey questions.
            </>,
            <>
              Then predict the <em>group's top {PREDICT}</em>, in order. Everyone's rankings make the board.
            </>,
            <>
              +{IN_TOP} for each pick that made the top {PREDICT}, +{IN_TOP + EXACT_BONUS} if it's in the exact spot.
            </>,
          ]}
        />
      );
    case 'survey':
      return (
        <StageBanner
          kicker="The survey"
          title={`Rank your top ${RANK} on your phone!`}
          sub="3 quick questions. Go with your gut."
          deadline={game.deadline}
          waitingOn={view.waitingOn}
        />
      );
    case 'predict':
      return (
        <StageBanner
          kicker={`Question ${view.qIndex} of ${view.qTotal}`}
          title={view.question}
          big
          sub={`What did the group rank #1, #2 and #3? Predict on your phone!`}
          deadline={game.deadline}
          waitingOn={view.waitingOn}
        >
          <ul className="su-options">
            {view.choices.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </StageBanner>
      );
    case 'board':
      return (
        <div className="stage">
          <p className="kicker">
            Question {view.qIndex} of {view.qTotal}
          </p>
          <h1 className="prompt su-question">{view.question}</h1>
          <div className="su-result">
            <ol className="su-board">
              {view.board.map((s) => (
                <li key={s.rank} className={s.choice ? 'open' : ''}>
                  <span className="su-rank">{s.rank}</span>
                  <span className="su-label">{s.choice ?? ''}</span>
                  {s.choice && (
                    <span className="su-callers">
                      {s.exact.map((w) => (
                        <Chicken key={w.id} color={w.color} size={34} className="pop-in" />
                      ))}
                      {s.near.map((w) => (
                        <Chicken key={w.id} color={w.color} size={26} className="pop-in near" />
                      ))}
                    </span>
                  )}
                  {s.points !== null && <span className="su-count">{s.points}</span>}
                </li>
              ))}
            </ol>
            {view.predictions && (
              <div className="su-preds">
                {view.predictions.map((p, n) => (
                  <div key={p.who.id} className="su-pred pop-in" style={{ animationDelay: `${n * 90}ms` }}>
                    <div className="su-pred-head">
                      <Chicken color={p.who.color} size={28} />
                      <span className="su-pred-name">{p.who.name}</span>
                      <b>+{p.points}</b>
                    </div>
                    <ol className="su-pred-picks">
                      {p.picks.map((x) => (
                        <li key={x.choice} className={`su-pred-pick ${x.hit}`}>
                          {x.choice} {x.hit === 'exact' ? '✓✓' : x.hit === 'in' ? '✓' : '✗'}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    case 'end':
      return <Podium rows={view.scores} title={['SURVEY', 'CHAMPION']} />;
  }
}
