import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: [
      "Welcome to SCRIBBLE RELAY! Write something silly... pass it on... draw it... describe it... and watch it fall apart beautifully!",
    ],
    write: ['Write a silly sentence! Or use the suggestion! Go!', 'Start your chain! Something fun to draw!'],
    draw: ["Draw what you see! You don't need talent! Just passion!", "Drawing time! Make it a masterpiece... or don't!"],
    describe: ['What IS that?! Describe the drawing!', 'Describe what you see! Be honest!'],
    showcase: ["It's SHOWTIME! Let's see how badly these went! Tap the laugh button when something cracks you up!"],
    chainStart: ["Here's {name}'s chain!", "Let's follow {name}'s chain!"],
    drawing: ['And {name} drew...', 'Then {name} drew this!', 'Behold! A masterpiece by {name}!'],
    winner: ['{name} got the most laughs! Comedy genius!', 'The funniest artist tonight... {name}!'],
  },
  sarcastic: {
    intro: ["Scribble Relay. Write, draw, describe, repeat. Like the telephone game, but with worse art."],
    write: ['Write a sentence. Something drawable. Please.', 'Start a chain. The bar is on the floor.'],
    draw: ['Draw it. Nobody expects much.', 'Time to draw. Lower your standards.'],
    describe: ['Describe the drawing. Be kind. Or accurate. Not both.', 'What is that. Use your words.'],
    showcase: ["Let's look at the damage. Tap the laugh button if you must."],
    chainStart: ["{name}'s chain. Prepare yourselves.", 'This one started with {name}. Sorry in advance.'],
    drawing: ['{name} drew this. Allegedly.', "{name}'s artistic interpretation."],
    winner: ['{name} got the most laughs. Mostly at, not with.'],
  },
  cartoon: {
    intro: ['BAWK! SCRIBBLE RELAY! Write it! Draw it! Describe it! Watch it go WRONG! Bawk bawk!'],
    write: ['Write something silly! Go go go!'],
    draw: ['Draw draw DRAW! Scribble scribble! Bawk!'],
    describe: ['What is it what is it?! Tell me!'],
    showcase: ['SHOWTIME! Tap the laugh button! BAWK!'],
    chainStart: ["{name}'s chain! Here we goooo!"],
    drawing: ['{name} drew THIS! Bawk!', 'Ooh! Art by {name}!'],
    winner: ['{name} is the FUNNIEST chicken! BAWK!'],
  },
  dj: {
    intro: ["This is Scribble Relay, on Party Fowl F.M. A story passed hand to hand... and it gets a little lost on the way."],
    write: ['Start us off with a sentence, night owls.'],
    draw: ['Sketch it out. Take your time.', 'Draw what you hear.'],
    describe: ['Tell me what you see.', 'Describe the picture for the listeners at home.'],
    showcase: ["Let's play back tonight's chains. Tap that laugh button when it hits."],
    chainStart: ["Here's how {name}'s story traveled..."],
    drawing: ['And then... {name} drew this.', 'An original by {name}.'],
    winner: ["{name}... tonight's crowd favorite. Goodnight."],
  },
};
