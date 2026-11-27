import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: ["It's FLOCK OFF! Shove your friends off the edge! Last bird standing wins the round! First to three takes it all!"],
    round: ['Round {n}! Welcome to {map}!', "Round {n} at {map}! Don't look down!"],
    go: ['FLOCK OFF!', 'GO GO GO!'],
    roundWin: ['{name} is the LAST BIRD STANDING!', '{name} takes the round! What a shove!'],
    draw: ['NOBODY survived that one! Unbelievable!'],
    matchPoint: ['{name} is ONE win away! Somebody stop them!'],
    scores: ['{leader} rules the roost right now!'],
    winner: ['{name} WINS FLOCK OFF! Nobody could push them around!', 'Your Flock Off champion... {name}!'],
  },
  sarcastic: {
    intro: ['Flock Off. You push each other off a platform. First to three wins. It is exactly as mature as it sounds.'],
    round: ['Round {n}. {map}. Try to stay on it this time.', 'Round {n}, {map}. The floor is optional, apparently.'],
    go: ['Go. Shove.', 'Off you go. Literally.'],
    roundWin: ['{name} stayed on a platform. The bar was on the floor. So were they.', '{name} wins the round by not falling. Inspiring.'],
    draw: ['Everyone fell off. Nobody wins. A perfect summary of this group.'],
    matchPoint: ['{name} needs one more. Maybe gang up on them. Just a thought.'],
    scores: ['{leader} is ahead. At pushing. Put it on your resume.'],
    winner: ['{name} wins Flock Off. The best at shoving friends. Congratulations, I guess.'],
  },
  cartoon: {
    intro: ['BAWK! FLOCK OFF! Push push PUSH! Last chicken on the floor wins! First to three! BAWK!'],
    round: ['Round {n}! {map}! Wheee!', 'BAWK! Round {n}! {map}!'],
    go: ['SHOVE SHOVE SHOVE!', 'BAWK! GO!'],
    roundWin: ['{name} is still standing! BAWK BAWK!', '{name} wins! Everybody else went SPLAT!'],
    draw: ['EVERYBODY FELL! Aaaaaah! Nobody wins! BAWK!'],
    matchPoint: ['{name} needs ONE MORE! Get them! GET THEM!'],
    scores: ['{leader} is the pushiest chicken!'],
    winner: ['{name} WINS FLOCK OFF! BAWK BAWK BAWK!'],
  },
  dj: {
    intro: ['This is Flock Off, on Party Fowl F.M. Push the others off the edge. Last one standing takes the round. First to three takes the night.'],
    round: ['Round {n}. Live from {map}.', 'Round {n}. {map}. Stay smooth, stay on the floor.'],
    go: ['And... shove.', 'Drop it.'],
    roundWin: ['{name}... last one on the floor. Smooth.', '{name} takes the round.'],
    draw: ['Nobody left on the floor. We call that dead air.'],
    matchPoint: ['{name}... one win from the top of the charts.'],
    scores: ['{leader} is topping the charts.'],
    winner: ["{name}... tonight's Flock Off champion. Goodnight."],
  },
};
