import type { HostProps } from '../client.ts';
import { DrawingView } from '../../client/shared/draw.tsx';
import { Podium } from '../../client/shared/scoreboard.tsx';
import { Intro, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import type { HostView, Item } from './types.ts';

const STEP_TITLE = {
  write: 'Write a silly sentence!',
  draw: 'Draw what your sentence says!',
  describe: 'Describe the drawing you got!',
};

export function ScribbleRelayHost({ view, game }: HostProps<HostView>) {
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['SCRIBBLE', 'RELAY']}
          accent="#4ade80"
          rules={[
            <>Write a silly sentence (or use the suggestion).</>,
            <>Pass it on: the next person <em>draws</em> it, the next <em>describes</em> the drawing, and so on.</>,
            <>Watch the chains play back. Tap 😂 on your phone when something cracks you up. Laughs are points!</>,
          ]}
        />
      );
    case 'step':
      return (
        <StageBanner
          kicker={`Step ${view.step} of ${view.steps}`}
          title={STEP_TITLE[view.kind]}
          sub="On your phone"
          deadline={game.deadline}
          waitingOn={view.waitingOn}
        />
      );
    case 'showcase': {
      const current = view.items.at(-1);
      const earlier = view.items.slice(0, -1);
      return (
        <div className="stage sr-showcase">
          <p className="kicker">
            Chain {view.chainIndex} of {view.chainCount}
            {view.owner ? ` · started by ${view.owner.name}` : ''}
          </p>
          <div className="sr-layout">
            <div className="sr-history">
              {earlier.map((it, i) => (
                <MiniItem key={i} item={it} />
              ))}
            </div>
            <div className="sr-current">{current ? <BigItem key={view.items.length} item={current} /> : <p className="pulse">Here it comes...</p>}</div>
          </div>
        </div>
      );
    }
    case 'end':
      return <Podium rows={view.scores} title={['COMEDY', 'GENIUS']} />;
  }
}

function Byline({ item }: { item: Item }) {
  return (
    <div className="sr-byline">
      <Chicken color={item.author.color} size={34} />
      <span>{item.author.name}</span>
      {item.laughs > 0 && <span className="sr-laughs pop-in">😂 {item.laughs}</span>}
    </div>
  );
}

function BigItem({ item }: { item: Item }) {
  return (
    <div className="sr-big pop-in">
      {item.type === 'drawing' ? (
        <DrawingView drawing={item.drawing ?? null} replayMs={3500} className="sr-big-drawing" />
      ) : (
        <p className="sr-big-text">“{item.text}”</p>
      )}
      <Byline item={item} />
    </div>
  );
}

function MiniItem({ item }: { item: Item }) {
  return (
    <div className="sr-mini">
      {item.type === 'drawing' ? <DrawingView drawing={item.drawing ?? null} className="sr-mini-drawing" /> : <p>“{item.text}”</p>}
      <Byline item={item} />
    </div>
  );
}
