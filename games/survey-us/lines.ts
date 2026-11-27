import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: [
      "Welcome to SURVEY US! We surveyed... YOU! Answer three quick questions, then try to guess the group's top answers on the board!",
    ],
    survey: ['Survey time! Answer fast, answer honest! First thing that pops into your head!', 'Three questions! Go with your gut!'],
    tally: ['Counting up the answers...', 'The survey says... hold on, still counting!'],
    board: ["Here's the question... {question}! Top answers are on the board! Start guessing!", '{question}! What did the group say? Guess!'],
    found: ['{name} found {answer}!', 'YES! {answer}! Nice one, {name}!'],
    top: ['And the number one answer... {answer}!', 'Number one on the board... {answer}!'],
    scores: ['{leader} is reading this group like a book!'],
    winner: ['{name} wins SURVEY US! The voice of the people!', 'Your survey champion... {name}!'],
  },
  sarcastic: {
    intro: ["Survey Us. We asked you questions, now you guess what you all said. Groundbreaking."],
    survey: ['Answer the survey. First thing that comes to mind. Try not to overthink it.', 'Three questions. You can handle three questions.'],
    tally: ['Counting your answers. Brace yourselves.', 'Tallying. This may be disappointing.'],
    board: ['{question}. Guess what your friends said. How well do you really know them.'],
    found: ['{name} found {answer}. Genius.', '{answer}. {name} got one. Calm down.'],
    top: ['The number one answer was {answer}. Predictable.', 'Top answer: {answer}. Of course it was.'],
    scores: ['{leader} is winning. Peak conformity.'],
    winner: ['{name} wins. Congratulations on thinking like everyone else.'],
  },
  cartoon: {
    intro: ['BAWK! SURVEY US! We ask YOU questions! Then you guess what EVERYBODY said! Bawk bawk!'],
    survey: ['Answer answer answer! Fast fast fast! Bawk!', 'Survey says... YOU answer first! Go!'],
    tally: ['Counting counting counting... my wings hurt!'],
    board: ['{question}! What did everybody say?! Guess guess guess!'],
    found: ['{name} found {answer}! BAWK!', 'Ding ding ding! {answer}! Go {name}!'],
    top: ['NUMBER ONE ANSWER... {answer}! BAWK!'],
    scores: ['{leader} is the brainiest chicken!'],
    winner: ['{name} WINS! The survey loves you! Bawk!'],
  },
  dj: {
    intro: ["This is Survey Us, on Party Fowl F.M. We polled the studio audience... and the audience is you."],
    survey: ['Call-in survey, night owls. First thing on your mind.', 'Three quick questions. Keep it real.'],
    tally: ['Counting the calls... stay with me.'],
    board: ["Tonight's survey question... {question}. What did the listeners say?"],
    found: ['{name} with {answer}. Nice pull.', '{answer}... right on the money, {name}.'],
    top: ["And the number one answer on tonight's chart... {answer}."],
    scores: ['{leader} is topping the charts.'],
    winner: ["{name}... tonight's voice of the people. Goodnight."],
  },
};
