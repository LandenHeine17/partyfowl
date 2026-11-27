// What the host says during Cluck Off, in each personality.
// Keys are used by server.ts via ctx.line(key, vars). "hype" doubles as the fallback.

import type { GameLines } from '../../shared/hosts.ts';

export const lines: GameLines = {
  hype: {
    intro: [
      "Welcome to CLUCK OFF! You'll get prompts on your phone... write something hilarious... and two of you go head to head while everyone else votes!",
      "It's CLUCK OFF time, baby! Answer prompts on your phone. Two answers enter... the crowd picks a winner!",
    ],
    loading: ['Hang tight... we are cooking up some FRESH prompts!', 'One second... the prompts are still in the oven!'],
    round1: ['Phones out! Get typing! Funny beats clever... and clever beats nothing!', "Round one! Let's see what you've got!"],
    round2: ['ROUND TWO! Points are DOUBLED! No pressure... okay, a little pressure!', 'Round two, everybody! Double points! Bring the heat!'],
    vote: ['Which one made you snort? Vote now!', 'Two answers enter... ONE answer leaves! Vote!', 'Vote for the funniest! Friendship is temporary... points are forever!'],
    reveal: ["Let's see who wrote what!", 'The people have spoken!', 'Ohhh, here we go!'],
    sweep: ["OHHHH! {name} SWEPT THE VOTE! That's FOWL PLAY, baby!", 'A CLEAN SWEEP for {name}! Unbelievable!'],
    tie: ["It's a TIE! Nobody wins... everybody wins!", 'Dead even! What a matchup!'],
    scores: ['{leader} is ruling the roost! {last}... we believe in you!', 'Look at {leader} go! {last}, the comeback starts NOW!'],
    final: ['THE FINAL FLAP! Everyone gets the SAME prompt! Make it count!', "It's the FINAL FLAP! One prompt, all of you, winner takes the crown!"],
    finalVote: ['Pick up to three favorites! Not your own... nice try!', 'Vote for your three favorites! Make them count!'],
    finalReveal: ['And the crowd goes WILD!', "Let's see those votes!"],
    winner: ['Ladies and gentlemen... {name} is your TOP CHICKEN!', '{name} WINS! Give it up for the TOP CHICKEN!'],
  },
  sarcastic: {
    intro: [
      'This is Cluck Off. You write something funny on your phone. Or you try to. Then everyone votes on whose attempt was less painful.',
      "Cluck Off. Two of you answer the same prompt, the rest judge you. It's like a job interview, but worse.",
    ],
    loading: ['Prompts are loading. Use this time to reflect on your choices.', 'One moment. Even the computer needs a minute to care.'],
    round1: ['Start typing. I believe in some of you.', 'Round one. Try to be funny. Lower bar than you think.'],
    round2: ['Round two. Double points. Double the disappointment.', "Round two. The points are doubled. Your talent, sadly, is not."],
    vote: ['Vote for the one that hurt less.', 'Pick one. Neither is great. Pick anyway.', 'Vote. Democracy was a mistake, but here we are.'],
    reveal: ["Let's see who's responsible.", 'And the authors are...', 'Time to name and shame.'],
    sweep: ['{name} swept the vote. Congratulations on being the least bad.', 'A sweep for {name}. Put it on your resume. Somewhere near the bottom.'],
    tie: ['A tie. How thrilling. Truly.', 'Perfectly balanced. Perfectly mediocre.'],
    scores: ['{leader} is winning. {last} is... also here.', "{leader} is in the lead. {last}, it's fine. It's not fine."],
    final: ['The final round. Everyone answers the same prompt. One last chance to disappoint me.', 'The Final Flap. Make it count. Or don\'t. You probably won\'t.'],
    finalVote: ['Pick up to three. Not your own. I can see you.', 'Vote for three. Yes, three. I know, it\'s a lot of decisions.'],
    finalReveal: ['The results. Brace yourselves.', 'Here they are. Try to act surprised.'],
    winner: ['{name} wins. I suppose someone had to.', 'Congratulations, {name}. You were the funniest. In this room. Tonight.'],
  },
  cartoon: {
    intro: [
      'BAWK! It\'s CLUCK OFF! Write funny stuff on your phone, two of you fight, everybody votes! Feathers WILL fly!',
      'Cluck cluck CLUCK OFF! Answer the prompts! Battle your friends! Bawk bawk BAWK!',
    ],
    loading: ['Laying some fresh prompts... hnnnngh... almost there!', 'Hold on hold on, the prompts are still hatching!'],
    round1: ['Type type type! Go go GO! Bawk!', 'Round one! Peck those keyboards, chickadees!'],
    round2: ['ROUND TWO! DOUBLE POINTS! I am so excited I might lay an egg!', 'Round two! Double the points, double the BAWKS!'],
    vote: ['Vote vote VOTE! Which one is funnier? Bawk!', 'Peck your favorite! Peck it! PECK IT!', 'Ooh ooh, which one? Vote vote vote!'],
    reveal: ['Who wrote it? Who wrote it?! BAWK!', 'The big reveal! My feathers are shaking!'],
    sweep: ['{name} SWEPT IT! I am LOSING MY FEATHERS! FOWL PLAY!', 'BAWK BAWK BAWK! A clean sweep for {name}!'],
    tie: ['A TIE?! Boing! Nobody saw that coming!', "It's a tie! Peck it out, you two!"],
    scores: ['{leader} is the top of the pecking order! {last}... bawk... keep trying!', '{leader} is winning! {last}, flap harder!'],
    final: ['THE FINAL FLAP! Everybody gets the same prompt! Bawk! Go go go!', 'Final round final round FINAL ROUND! Bawk!'],
    finalVote: ['Pick three favorites! Not your own! I am watching you! Bawk!', 'Three votes! Peck peck peck!'],
    finalReveal: ['Here come the votes! BAWK!', "Let's see let's see let's SEE!"],
    winner: ['{name} is the TOP CHICKEN! Bawk bawk BAWK!', 'WINNER WINNER CHICKEN DINNER! Oh no. Wait. Congratulations, {name}!'],
  },
  dj: {
    intro: [
      "You're listening to Cluck Off, on Party Fowl F.M. Write something smooth on your phone... two of you face off... and the listeners call in their votes.",
      "Coming up next on Party Fowl F.M.... it's Cluck Off. Two answers, one prompt, and the audience decides.",
    ],
    loading: ['Stay with me... the next set of prompts is cueing up.', "We'll be right back after these prompts finish loading."],
    round1: ['Phones out, night owls. Let the words flow.', 'Round one. Take your time... but not too much time.'],
    round2: ['Round two on the airwaves. Double points, baby.', "We're heating up. Round two, doubled points."],
    vote: ["Lines are open... call in your vote.", 'Which one sounds like a hit? Vote now.', 'Two tracks, one chart. Cast your vote.'],
    reveal: ["Let's spin the results.", 'And the artists are...', 'Hot off the press...'],
    sweep: ["{name} with a clean sweep. That's a certified number one hit.", 'A sweep for {name}. Mmm. Platinum.'],
    tie: ['A tie. Two hits, one chart position. Beautiful.', "Neck and neck. That's how you keep the listeners hooked."],
    scores: ['{leader} is topping the charts tonight. {last}... still climbing.', 'At number one... {leader}. And holding down the bottom... {last}.'],
    final: ['And now... the final track of the night. The Final Flap. Everyone gets the same prompt.', 'Last call, night owls. The Final Flap. Make it smooth.'],
    finalVote: ['Pick up to three favorites. Not your own, now.', 'Request line is open. Three votes each.'],
    finalReveal: ["Here's tonight's countdown.", "Let's see what made the charts."],
    winner: ["{name}... you're tonight's number one. Goodnight, night owls.", "And topping the charts tonight... {name}. That's the show."],
  },
};
