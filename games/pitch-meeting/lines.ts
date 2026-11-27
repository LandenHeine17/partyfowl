import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: [
      "Welcome to PITCH MEETING! You've got a problem... and a GENIUS invention to solve it! Draw it, name it, pitch it... and convince everyone to invest!",
    ],
    create: ['Inventors! Draw your invention, give it a name, and a catchy slogan!', 'Time to invent! Make it BIG! Make it BOLD!'],
    present: ['Next up... {name}! Pitch it to us!', "{name}, the floor is yours! What've you got?!", 'Please welcome inventor {name}!'],
    invest: ["Investors! Split your money between the inventions you love! You can't invest in your own!", 'Time to invest! Put your money where your mouth is!'],
    results: ['And the biggest investment goes to... {name}! {amount} dollars!', '{name} raised {amount} dollars! CHA-CHING!'],
    scores: ['{leader} is the richest inventor in the room!'],
    winner: ['{name} wins PITCH MEETING! A billion-dollar genius!', 'Your top entrepreneur... {name}!'],
  },
  sarcastic: {
    intro: ['Pitch Meeting. You solve a problem with an invention nobody needs. Then you ask your friends for money. Very realistic.'],
    create: ['Invent something. Draw it. Name it. Lie about how useful it is.', 'Time to invent. The patent office is not holding its breath.'],
    present: ['{name}, pitch your invention. We are all very busy.', 'Next pitch. {name}. Impress us. Or try.'],
    invest: ['Invest your fake money. Spend it wisely. Or like a venture capitalist.'],
    results: ['{name} raised {amount} dollars. For that. Remarkable.', 'The top investment went to {name}. {amount} dollars. Questionable decisions all around.'],
    scores: ['{leader} is winning. Money talks. Unfortunately.'],
    winner: ['{name} wins. Congratulations on fooling your investors.'],
  },
  cartoon: {
    intro: ['BAWK! PITCH MEETING! Invent stuff! Draw stuff! Get MONEY! Bawk bawk!'],
    create: ['Invent invent INVENT! Draw it! Name it! Bawk!'],
    present: ['{name}! Show us show us SHOW US!', 'Next inventor: {name}! Bawk!'],
    invest: ['Money money money! Give it to your favorites! Bawk!'],
    results: ['{name} got {amount} dollars! I want to buy SO MANY SEEDS!'],
    scores: ['{leader} is the richest chicken!'],
    winner: ['{name} WINS! Billionaire chicken! BAWK!'],
  },
  dj: {
    intro: ["This is Pitch Meeting, on Party Fowl F.M. Bring me your problems... and your brilliant, beautiful inventions."],
    create: ['Inventors... sketch your masterpiece. Give it a name the world will remember.'],
    present: ['Next on the mic... {name}, with their latest creation.', 'Taking the stage... inventor {name}.'],
    invest: ["Investors... where's your money going tonight?"],
    results: ['{name}... raising {amount} dollars. Smooth.', 'Top of the charts tonight... {name}, with {amount} dollars.'],
    scores: ['{leader} is leading the money charts.'],
    winner: ["{name}... tonight's mogul. Goodnight."],
  },
};
