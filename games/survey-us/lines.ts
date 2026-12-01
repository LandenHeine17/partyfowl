import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: [
      "Welcome to SURVEY US! We surveyed... YOU! Rank your favorites, then predict what the whole group put on top!",
    ],
    survey: ['Survey time! Rank your top five! Go with your gut!', 'Three questions! Tap your favorites in order!'],
    board: ["{question}! What did the GROUP put in the top three? Lock in your predictions!", '{question}! Predict the top three, in order!'],
    top: ['And the number one answer... {answer}!', 'Number one on the board... {answer}!'],
    perfect: ['{name} called the WHOLE top three! Perfect!', 'PERFECT prediction from {name}!'],
    scores: ['{leader} is reading this group like a book!'],
    winner: ['{name} wins SURVEY US! The voice of the people!', 'Your survey champion... {name}!'],
  },
  sarcastic: {
    intro: ['Survey Us. Rank some things, then guess how everyone else ranked them. Riveting.'],
    survey: ['Rank your top five. It is not a test. Well, it is a little bit.', 'Three questions. Five taps each. You can handle that.'],
    board: ['{question}. Predict the top three. How well do you really know these people.'],
    top: ['The number one answer was {answer}. Predictable.', 'Top answer: {answer}. Of course it was.'],
    perfect: ['{name} got the whole top three. Spooky.'],
    scores: ['{leader} is winning. Peak conformity.'],
    winner: ['{name} wins. Congratulations on thinking like everyone else.'],
  },
  cartoon: {
    intro: ['BAWK! SURVEY US! Rank your faves! Then guess what EVERYBODY picked! Bawk bawk!'],
    survey: ['Tap tap tap! Your top five! Fast fast fast! Bawk!', 'Survey time! Pick your favorites in order!'],
    board: ['{question}! What did everybody pick?! Top three, go go go!'],
    top: ['NUMBER ONE ANSWER... {answer}! BAWK!'],
    perfect: ['{name} got ALL THREE! Bawk bawk BAWK!'],
    scores: ['{leader} is the brainiest chicken!'],
    winner: ['{name} WINS! The survey loves you! Bawk!'],
  },
  dj: {
    intro: ["This is Survey Us, on Party Fowl F.M. Rank your favorites... then call the group's top three."],
    survey: ['Request line is open. Rank your top five.', 'Three quick questions. Keep it real.'],
    board: ["Tonight's survey question... {question}. Call the top three, in order."],
    top: ["And the number one answer on tonight's chart... {answer}."],
    perfect: ['{name} called the whole chart. Smooth.'],
    scores: ['{leader} is topping the charts.'],
    winner: ["{name}... tonight's voice of the people. Goodnight."],
  },
};
