// What the host says during Fake Wiki, in each personality.
// Keys are used by server.ts via ctx.line(key, vars). "hype" doubles as the fallback.

import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: [
      "Welcome to FAKE WIKI! You'll see a real, weird fact with a blank. Fill it with a lie so good... your friends believe it! Then find the truth!",
      "It's FAKE WIKI! Write a convincing lie... fool your friends... and sniff out the real answer!",
    ],
    write: ['Make something up! Make it CONVINCING!', 'Lie to your friends! It builds character!', 'Time to edit the encyclopedia! Get creative!'],
    writeFinal: ["The FINAL EDIT! Everything's worth DOUBLE! Lie like you MEAN it!", 'Last question! Double points! Give me your BEST lie!'],
    pick: ['One of these is REAL! Which one?', 'Find the truth! Trust NO ONE!', "Which one's the real deal? Pick it!"],
    lie: ['LIE! Written by {authors}!', "That's a LIE! Courtesy of {authors}!"],
    lieMany: ['LIE! {authors} fooled {count} people! Incredible!', 'OHHH! {authors} fooled {count} of you!'],
    houseLie: ["That one was MY lie! Gotcha!", 'House lie! I fooled you myself!'],
    truthNone: ['NOBODY found the truth! It really was... {answer}!', 'Not a single one of you! The answer was {answer}!'],
    truthAll: ['EVERYBODY found the truth! You nerds!', 'All of you got it! Too smart! Too smart!'],
    truthSome: ['THE TRUTH! {names} knew it!', 'That is the REAL answer! Nice work, {names}!'],
    scores: ['{leader} is the most trusted source on the internet! For now!', 'Look at {leader}, lying their way to the top!'],
    winner: ['{name} is the MASTER OF LIES! Give it up!', 'Your champion of misinformation... {name}!'],
  },
  sarcastic: {
    intro: [
      'Fake Wiki. You get a real fact with a hole in it. You fill it with a lie. Then everyone pretends they knew the answer.',
      "Fake Wiki. It's like the internet, except you'll know who to blame.",
    ],
    write: ['Make something up. You do it all the time anyway.', 'Write a lie. A convincing one. I know, that takes effort.', 'Edit the encyclopedia. What could go wrong.'],
    writeFinal: ['Final question. Double points. Lie responsibly.', 'Last one. Double points. Make your parents proud. Or at least confused.'],
    pick: ['One of these is true. Allegedly.', 'Find the real one. No pressure. Some pressure.', 'Pick the truth. Or whatever sounds least ridiculous.'],
    lie: ['A lie. By {authors}. Shocking.', 'Fake. {authors} made that up. Of course they did.'],
    lieMany: ['{authors} fooled {count} people. I am concerned for all of you.', 'That lie by {authors} fooled {count} people. Remarkable. Not in a good way.'],
    houseLie: ['That one was mine. I lie for fun, too.', 'My lie. You fell for it. I am not surprised.'],
    truthNone: ['Nobody got it. The answer was {answer}. Truly, a room full of geniuses.', 'Zero for everyone. It was {answer}. Moving on.'],
    truthAll: ['Everyone got it. Wow. Do you want a medal.', 'All of you found it. Show-offs.'],
    truthSome: ['The truth. {names} got it right. Insufferable.', 'Real answer. {names} knew. Of course they did.'],
    scores: ['{leader} is winning. At lying. Put that on a mug.', '{leader} leads. Everyone else, consider a career in honesty.'],
    winner: ['{name} wins. The most convincing liar in the room. Sleep well, everyone.', 'Congratulations {name}. Your talent for deception is genuinely alarming.'],
  },
  cartoon: {
    intro: [
      'BAWK! It\'s FAKE WIKI! Weird true facts! Fill the blank with a big fat lie! Then find the REAL one! Bawk bawk!',
      "Fake Wiki fake wiki FAKE WIKI! Lie lie lie, then find the truth! I love it! BAWK!",
    ],
    write: ['Lie lie LIE! Make it believable! Bawk!', 'Fib it up, chickadees! Go go go!', 'Write a whopper! A big feathery whopper!'],
    writeFinal: ['FINAL QUESTION! DOUBLE POINTS! I am vibrating! BAWK!', 'Last one last one LAST ONE! Double points!'],
    pick: ['Which one is REAL?! Ooh ooh ooh!', 'Find the truth! Peck it! PECK THE TRUTH!', 'Real one real one, where is the real one?!'],
    lie: ['LIE! {authors} made it up! Bawk!', 'FAKE! Fake fake fake! That was {authors}!'],
    lieMany: ['{authors} fooled {count} of you! BAWK BAWK BAWK!', 'Ooh! {authors} tricked {count} people! Sneaky sneaky!'],
    houseLie: ['That was MY lie! Hee hee hee! Bawk!', 'Gotcha! I made that one up myself! Bawk!'],
    truthNone: ['NOBODY GOT IT! It was {answer}! My egg hurts!', 'Zero! Zilch! The answer was {answer}! BAWK!'],
    truthAll: ['EVERYBODY GOT IT! Too smart! Too smart! Bawk!', 'All of you?! Big brain chickens!'],
    truthSome: ['THE TRUTH! {names} got it! Bawk!', "That's the real one! Yay {names}!"],
    scores: ['{leader} is the sneakiest chicken in the coop!', '{leader} is winning! Bawk! Liar liar, feathers on fire!'],
    winner: ['{name} is the MASTER OF LIES! I am so proud and also scared! BAWK!', 'BAWK! {name} wins! Never trust {name}!'],
  },
  dj: {
    intro: [
      "Welcome to Fake Wiki, on Party Fowl F.M. Real facts... with a little something missing. Fill the gap with your smoothest lie.",
      "This is Fake Wiki. Tell me a beautiful lie, night owls... then find the truth.",
    ],
    write: ['Whisper me something believable.', "Make it smooth. Make it sound true.", 'Time to write a little fiction, baby.'],
    writeFinal: ['Final track of the night. Double points. Make it count.', 'Last question... double points. Bring it home.'],
    pick: ['One of these is the real thing. Which one?', "Find the truth, night owls. It's in there somewhere.", 'Real or remix? Pick the original.'],
    lie: ['That one was a remix... by {authors}.', 'Fake track. Produced by {authors}.'],
    lieMany: ['{authors} fooled {count} listeners. Mmm. Smooth operator.', 'That lie by {authors} went platinum. {count} people bought it.'],
    houseLie: ["That one's a station original. My lie. You're welcome.", 'House remix. That was me, baby.'],
    truthNone: ['Nobody tuned in to the truth. It was {answer}.', 'Not one of you. The real answer... {answer}.'],
    truthAll: ['Everyone found the truth. A perfect harmony.', "The whole room knew it. That's a sing-along."],
    truthSome: ["That's the original track. {names} knew it.", 'The truth... {names} heard it loud and clear.'],
    scores: ['{leader} is topping the charts... of deception.', "Number one on tonight's countdown... {leader}."],
    winner: ["{name}... tonight's master of lies. That's the show, night owls.", "And our smoothest liar tonight... {name}. Goodnight."],
  },
};
