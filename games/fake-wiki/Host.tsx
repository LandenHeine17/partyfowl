import { useEffect, useRef } from 'react';
import type { HostProps } from '../client.ts';
import { sfx } from '../../client/shared/sound.ts';
import { BigTimer, Chicken, PlayerChip } from '../../client/shared/ui.tsx';
import { Podium, Scoreboard, Waiting } from '../../client/shared/scoreboard.tsx';
import type { Article, HostView, OptionCard } from './types.ts';

export function FakeWikiHost({ view, game }: HostProps<HostView>) {
  usePhaseSounds(view);
  const kicker = view.final ? 'Final Edit · double points' : `Question ${view.question} of ${view.totalQuestions}`;

  switch (view.phase) {
    case 'intro':
      return <Intro />;
    case 'write':
      return (
        <div className="fw-stage">
          <p className="kicker">{kicker}</p>
          <ArticleCard article={view.article!} big />
          <div className="fw-write-row">
            <p className="fw-instruction">Write a convincing lie on your phone!</p>
            <BigTimer deadline={game.deadline} />
          </div>
          <Waiting who={view.waitingOn} />
        </div>
      );
    case 'pick':
    case 'reveal':
      return (
        <div className="fw-stage">
          <p className="kicker">{view.phase === 'pick' ? `${kicker} · find the truth` : kicker}</p>
          <ArticleCard article={view.article!} />
          <div className={`fw-options n${Math.min(view.options.length, 9)}`}>
            {view.options.map((o) => (
              <Option key={o.id} option={o} spotlight={view.spotlight === o.id} />
            ))}
          </div>
          {view.phase === 'pick' && <Waiting who={view.waitingOn} />}
        </div>
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker={`After question ${view.question}`} title="Most Trusted Sources" />;
    case 'end':
      return <Podium rows={view.scores} title={['MASTER', 'OF LIES']} />;
  }
}

function usePhaseSounds(view: HostView) {
  const key = `${view.phase}:${view.question}:${view.spotlight ?? ''}`;
  const prev = useRef('');
  useEffect(() => {
    if (prev.current === key) return;
    prev.current = key;
    if (view.phase === 'reveal') {
      const o = view.options.find((x) => x.id === view.spotlight);
      if (o?.isTruth) sfx.reveal();
      else sfx.buzz();
    } else if (view.phase === 'end') sfx.fanfare();
    else sfx.whoosh();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Intro() {
  return (
    <div className="fw-stage">
      <h1 className="fw-title">
        FAKE <span>WIKI</span>
      </h1>
      <ol className="co-rules">
        <li>
          <b>1.</b> You'll see a weird but <em>true</em> fact with a blank in it.
        </li>
        <li>
          <b>2.</b> Fill the blank with a lie that sounds real.
        </li>
        <li>
          <b>3.</b> Find the real answer for <b>1000</b>. Every friend your lie fools earns you <b>500</b>.
        </li>
      </ol>
    </div>
  );
}

/** "Encyclopedia" card. The blank is drawn as a highlighted gap. */
export function ArticleCard({ article, big = false }: { article: Article; big?: boolean }) {
  const [before, after] = article.text.split('___');
  return (
    <article className={`fw-article ${big ? 'big' : ''}`}>
      <header>
        <h2>{article.topic}</h2>
        <p>From Fake Wiki, the encyclopedia anyone can lie to</p>
      </header>
      <p className="fw-text">
        {before}
        {after !== undefined && <span className="fw-blank">?????</span>}
        {after}
      </p>
    </article>
  );
}

function Option({ option, spotlight }: { option: OptionCard; spotlight: boolean }) {
  const cls = ['fw-option', option.revealed ? (option.isTruth ? 'truth' : 'lie') : '', spotlight ? 'spotlight' : ''].join(' ');
  return (
    <div className={cls}>
      <p className="fw-option-text">{option.text}</p>
      {option.revealed && (
        <>
          <span className="fw-stamp">{option.isTruth ? 'TRUE' : 'LIE'}</span>
          <div className="fw-meta">
            {!option.isTruth && (
              <div className="fw-authors">
                {option.authors?.length ? (
                  option.authors.map((a) => <PlayerChip key={a.id} name={a.name} color={a.color} />)
                ) : (
                  <span className="chip">🐔 House lie</span>
                )}
              </div>
            )}
            <div className="fw-pickers">
              {option.pickers?.map((p) => (
                <Chicken key={p.id} color={p.color} size={30} className="pop-in" />
              ))}
            </div>
            {!!option.points && (!!option.pickers?.length || option.isTruth) && (option.isTruth || option.authors?.length) ? (
              <span className="fw-points">
                +{option.points}
                {option.isTruth ? ' each' : ''}
              </span>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
