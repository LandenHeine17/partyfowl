// Survey Us rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanRanking, rankChoices, scorePrediction } from './rules.ts';

const C = ['Pepperoni', 'Pineapple', 'Mushroom', 'Sausage', 'Olives', 'Bacon', 'Ham', 'Onion', 'Jalapeño', 'Anchovies'];

test('the group ranking counts both how many picked a choice and how high they ranked it', () => {
  const ranked = rankChoices(C, [
    ['Pepperoni', 'Mushroom', 'Bacon', 'Ham', 'Onion'],
    ['Pepperoni', 'Bacon', 'Mushroom', 'Olives', 'Ham'],
    ['Pineapple', 'Bacon', 'Pepperoni', 'Ham', 'Olives'],
  ]);
  // Pepperoni 5+5+3 = 13, Bacon 3+4+4 = 11, Mushroom 4+3 = 7, Ham 2+1+2 = 5, Pineapple 5.
  assert.deepEqual(
    ranked.slice(0, 3).map((r) => [r.choice, r.points]),
    [['Pepperoni', 13], ['Bacon', 11], ['Mushroom', 7]],
  );
  // Ham and Pineapple tie on 5: Pineapple has a #1 pick, so it goes first.
  assert.deepEqual(ranked.slice(3, 5).map((r) => r.choice), ['Pineapple', 'Ham']);
  assert.equal(ranked.find((r) => r.choice === 'Anchovies')!.points, 0);
  assert.equal(ranked.length, C.length);
});

test('ties with no other difference keep the listed order', () => {
  const ranked = rankChoices(['A', 'B', 'C'], []);
  assert.deepEqual(ranked.map((r) => r.choice), ['A', 'B', 'C']);
});

test('people who never answered just leave the tally out', () => {
  const ranked = rankChoices(C, [['Ham', 'Onion', 'Olives', 'Bacon', 'Sausage'], []]);
  assert.equal(ranked[0].choice, 'Ham');
  assert.equal(ranked[0].pickers, 1);
});

test('predictions score 100 per top-3 choice, 300 in the exact spot', () => {
  const top = ['Pepperoni', 'Bacon', 'Mushroom', 'Pineapple', 'Ham'];
  assert.deepEqual(scorePrediction(top, ['Pepperoni', 'Bacon', 'Mushroom']), { total: 900, hits: ['exact', 'exact', 'exact'] });
  assert.deepEqual(scorePrediction(top, ['Bacon', 'Pepperoni', 'Ham']), { total: 200, hits: ['in', 'in', 'miss'] });
  // 4th and 5th place don't count: only the top 3.
  assert.deepEqual(scorePrediction(top, ['Pineapple', 'Ham', 'Mushroom']), { total: 300, hits: ['miss', 'miss', 'exact'] });
});

test('a ranking from a phone must be exactly n different real choices', () => {
  assert.deepEqual(cleanRanking(['Ham', 'Onion', 'Bacon'], C, 3), ['Ham', 'Onion', 'Bacon']);
  assert.equal(cleanRanking(['Ham', 'Ham', 'Bacon'], C, 3), null);
  assert.equal(cleanRanking(['Ham', 'Onion'], C, 3), null);
  assert.equal(cleanRanking(['Ham', 'Onion', 'Pizza'], C, 3), null);
  assert.equal(cleanRanking('Ham', C, 3), null);
  assert.equal(cleanRanking(['Ham', 'Onion', 7], C, 3), null);
});
