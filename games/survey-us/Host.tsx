import type { HostProps } from '../client.ts';
import { Podium } from '../../client/shared/scoreboard.tsx';
import { Intro, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import type { HostView } from './types.ts';

export function SurveyUsHost({ view, game }: HostProps<HostView>) {
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['SURVEY', 'US']}
          accent="#ff9f1c"
          rules={[
            <>Answer 3 quick survey questions on your phone. First thing that pops into your head!</>,
            <>We put the group's <em>top 5 answers</em> on a hidden board.</>,
            <>Guess what everyone said. 3 guesses per board. Points for every person who gave that answer!</>,
          ]}
        />
      );
    case 'survey':
      return <StageBanner kicker="The survey" title="Answer the survey on your phone!" sub="3 quick questions" deadline={game.deadline} waitingOn={view.waitingOn} />;
    case 'tally':
      return <StageBanner kicker="The survey says..." title={<span className="pulse">Counting your answers...</span>} />;
    case 'guess':
    case 'board':
    case 'scores':
      return (
        <div className="stage">
          <p className="kicker">
            Question {view.qIndex} of {view.qTotal}
          </p>
          <h1 className="prompt su-question">{view.question}</h1>
          <div className="su-layout">
            <ol className="su-board">
              {view.slots.map((s) => (
                <li key={s.rank} className={s.label && s.label !== '—' ? 'open' : s.label === '—' ? 'empty' : ''}>
                  <span className="su-rank">{s.rank}</span>
                  <span className="su-label">{s.label ?? ''}</span>
                  {s.count !== null && <span className="su-count">{s.count}</span>}
                  {s.finder && s.label && <Chicken color={s.finder.color} size={34} className="pop-in" />}
                </li>
              ))}
            </ol>
            {view.phase === 'guess' && (
              <div className="su-feed">
                {view.feed.map((f, i) => (
                  <div key={`${f.who.id}-${f.text}-${i}`} className={`su-guess pop-in ${f.hit ? 'hit' : 'miss'}`}>
                    <Chicken color={f.who.color} size={26} />
                    <span>{f.text}</span>
                    <b>{f.hit ? `#${f.hit}` : '✗'}</b>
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
