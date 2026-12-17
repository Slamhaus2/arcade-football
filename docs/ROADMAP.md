# Roadmap

Each milestone ends with something playable. We play-test it, then agree on the next one before work starts.

## Milestone 1: one play, start to whistle (versus CPU) — built 2026-12-12, waiting for play-testing

Notes from building it:
- **Touchdowns, interceptions, safeties and turnovers on downs** show their message, then restart the drive at your own 25. Real scoring and possession changes are Milestone 2.
- **Run blocking:** on HB DIVE the receivers line up tight and block the linebackers.
- **Computer defense tuning:** defenders keep a cushion off the line, read a throw for 0.4 s before breaking on it, and sprint when chasing the ball carrier.
- **Balance against a test bot that throws without reading the defense** (`npm run balance`):

  | Play | Completion rate | Average gain |
  |---|---|---|
  | Slant | ~44% | ~9 yds |
  | Go route | ~62% | ~26 yds |
  | Swing | ~42% | ~4 yds |
  | Dive | — | ~2.4 yds |

  Real play-testing decides from here.

**Goal:** line up, snap, and either pass or run against a computer defense, until the tackle. Down and distance update, and you go again.

Built on the real architecture from day one: a server-authoritative Node server running the shared game code, with the browser as client. That way online play is not a rewrite later.

**In scope**
- Project setup: Vite and TypeScript client, Node server with `ws`, `shared/` game code, `npm run dev` with one port to share.
- PS1 field: pixel-art grass, yard lines, numbers, end zones, goalposts, a placeholder stadium box.
- **First Blender player:** a low-poly body built by a script and exported as glTF, in two team colours. It has a stance pose and a run cycle; other actions use simple placeholder poses.
- Camera behind the offense, like Madden.
- **One offensive pass play and one run play.** For this milestone you pick between them with a key; there's no play-calling screen yet.
- **One defensive play (man coverage),** run fully by the computer.
- Your controls: move, turbo, snap, throw to a receiver by button, control the receiver after the catch or the runner after the handoff.
- **AI:** line blocking, receivers running routes, defensive line rushing, man coverage, pursuit, tackling on contact.
- **Pass outcomes:** catch, incomplete or interception.
- **After the play:** downed or out of bounds, whistle, ball spotted, down and distance updated on a small HUD.
- Keyboard and gamepad.

**Not in this milestone:** play-calling screen, clock, scoring, juke, spin, dive, late hits, switching players on defense, kicking, online lobby, CPU offense.

**Done when** you can run about 10 plays in a row against the computer defense, the down and distance are always right, and running at 60 fps feels smooth.

## Milestone 2: a full game versus CPU — built 2026-12-12, waiting for play-testing
Notes from building it:
- QB scrambling: defensive ends now keep contain while the QB holds the ball, a linebacker spies once the QB leaves the pocket, and blockers lose their man faster when the QB runs wide. An always-scramble QB now loses about 2 yards and is sacked about 90% of the time (it was +8.6 yards against MAN, never sacked). A hard "pocket box" is still an option if humans find it too easy.
- Game length: with the clock running only during plays, a game was about 290 plays and both teams scored 50–90 points. Fixed with a 10-second runoff between plays (`PLAY_RUNOFF`, user's decision): about 66 plays a game, CPU-vs-CPU scores around 6–20.
- Runs are weak against the computer (dive about 1 yard, sweep about 0). Human cuts and jukes should do better.
- Touchdowns are worth 6 until kicking (extra points) comes in Milestone 3. After a score the other team starts at its own 25.
- Play-calling screens (6 offensive and 4 defensive plays), with the 15-second play clock.
- Quarters and clock, scoring, touchdowns, turnover on downs, safeties, halftime, end of game.
- Taking over and switching players on defense. All defensive plays (zone, blitz, goal line).
- Juke, spin, dive, dive tackle, late hits.
- CPU offense: play calling, QB reads, runner AI.

## Milestone 3: kicking — built 2026-12-12, waiting for play-testing
- The kick meter (power, then accuracy).
- Kickoffs, punts, field goals and extra points, with returns and the CPU kicker.
- The CPU's 4th-down decisions.
- Also built (user request): tap the throw button for a lob, hold it for a bullet. The QB winds up for 0.22–0.5 s. In testing, lobs complete more deep (about 56% vs 41%) and bullets more at mid range (about 70% vs 62%).
Notes from building it:
- The kick meter runs in the browser so lag can't spoil the timing; the server does the kicking.
- Kickoff out of bounds: the receivers get the ball at their 40. A kick that lands in the end zone is a touchback (25 on a kickoff, 20 on a punt). A missed field goal goes over at the spot of the kick (or the 20). After a safety, the team that gave it up kicks off from its 20.
- No blocked kicks, fair catches, onside kicks or 2-point tries (not in the agreed scope).
- CPU vs CPU now: FG makes about 70%, XP almost always good, punts net about 37 yards, kickoffs start about the own 22.

## Milestone 4: online versus — built 2026-12-12, waiting for a real test over ngrok / Cloudflare
- Rooms, a join link and room codes, lobby, picking sides.
- Smoothing tuned for real latency: your player moves instantly and everyone else is drawn smoothly.
- Reconnects, and what happens when a player leaves.
- Test with you and your friend over ngrok or Cloudflare.
- Also: the stick works the play-calling menu, and the camera always sits behind the offense (user requests).
Notes from building it:
- Rooms have 4-letter codes (no I/L/O). The link is `/?room=CODE`. Each seat has a token saved in the browser, so reconnecting or refreshing puts you back in your seat; opening the game in a second tab moves you there.
- A dropped player pauses the game for up to 60 s (`RECONNECT_SECS`), then the computer takes the team until they're back. Leaving (Esc, then LEAVE GAME) hands the team to the computer straight away. Empty rooms close after 5 minutes.
- Prediction: the browser runs your steered player ahead with the server's own movement rules and eases in any correction. It stops predicting during jukes, spins, dives, tackles and while down. Everyone else is drawn 100 ms behind, timed by server tick so jitter doesn't show.
- Measured with 80 ms fake lag each way: your player reacts within a frame; the server's copy follows ~200 ms later; corrections while running are under ~0.2 yd.
- Not yet tried over a real tunnel with two people: that's the remaining item.

### Fixes after Milestone 4 play-testing (2026-12-12)
- Gamepad A now picks on the title, lobby and leave menus.
- Kickoffs caught in the end zone can be run out; A/L takes a knee for a touchback at the 25. The CPU returner kneels most of the time when deep.
- HB SWEEP: the RB lines up on the side he runs to.
- Catch odds depend on how open the receiver was at the throw (5+ yards open: ~99%).
- Delay of game: 20 s play clock for human offenses, 5 yards.

## Milestone 5: art and sound pass — built 2026-12-12, waiting for play-testing
- New animations (Blender script): sprint (on turbo), wrap-up tackle, get up after the whistle, QB handoff.
- Linemen (numbers 50–79) get a stockier body with a gut; everyone wears his number front and back.
- Stadium: light towers, a scoreboard over each end stand, a crowd that bounces when it's fired up; the title screen flies around the stadium behind a new logo.
- Sound, all synthesised in the browser (no files): hike call, whistle, hits, kicks, throws, catches, cuts, menu blips, a crowd that murmurs during plays and roars on touchdowns, picks, sacks and big gains, a horn on touchdowns. SOUND ON/OFF on the title screen, M in a game.
- Not done: music (yours to write if you want it), team names and colours (still HOME/AWAY), QB-under-centre stance (every formation is shotgun).

### After Milestone 5 (2026-12-12)
- The camera swings round behind the runner on kick returns and interceptions. Esc/Start pauses a game against the computer.
- Defense: a play-the-ball button (Y / K) for interceptions.
- More plays: 8 pass, 6 run (incl. a QB draw), 8 defenses; the offense's menu has PASS / RUN / SPECIAL tabs.
- Delay of game never moves the ball inside the 1.

### Fixes and stadium pass (2026-12-13)
- Pause works online too: Esc/Start stops the game and the clock for both players, the other player sees "HOME PAUSED THE GAME", and play carries on once nobody is paused. The pause menu has RESUME and LEAVE GAME.
- Kick returns and picks: the camera no longer flicks back to the kicking team at the whistle (it stays with whoever has the ball until the next snap). The simulation test now checks for this.
- Yard numbers were painted mirror-image (2s and 5s swapped); fixed.
- Stadium: the stands are one closed two-deck bowl (padded wall with sponsor panels, lower deck, lit ribbon board, upper deck, outer wall with windows and entrances), with the corners filled in. A press box sits on the home side. The scoreboards stand on top of each end stand on two legs, with a marquee strip, bulbs round the face, and the game's name when no game is on and on the back. Lattice light towers behind the corners. Team benches, coolers and bench areas on the sidelines, a white restraining line, end zone pylons, goalpost padding and wind flags. Outside: a banded sky with small clouds, grass and a car park.
- Animation pass: receivers get their hands up as the ball arrives (Reach), then snag it, pull it in and tuck it (Catch). Ball carriers run with the ball tucked under the right arm (Carry / CarrySprint), and the ball is drawn there. "Play the ball" is a real jump (Leap). Catches, throws and handoffs on the move play over running legs instead of sliding along frozen. Every change of animation blends over two frames instead of snapping. Also: hips and shoulders twist in the run, idle and ready stances breathe, blockers drive their feet, and dives push off first.
- Online team names: each player names their own team in the lobby (TEAM NAME box; letters, digits and spaces, up to 8 so it fits across the end zone). The name is remembered in the browser, follows you if you switch sides, and is fixed at kickoff. It's shown in the lobby, the HUD, "ball on", notices, the final banner, the scoreboards, the wall pads and your end zone. Games against the computer stay HOME / AWAY.
- Turbo: regen waits 0.6 s after you let go. Run it completely dry and you're WINDED (red, blinking bar): no turbo until the bar is completely full again (user's rule). Holding the button no longer gives a trickle of turbo.
- What happened on the play: after the whistle a splash names it (TOUCHDOWN!, SACK!, INTERCEPTED!, SAFETY!, IT'S GOOD!, NO GOOD, TURNOVER ON DOWNS, FIRST DOWN!, or the plain result), sized by how big a deal it is, with a detail line and a LATE HIT! tag. Touchdowns and made kicks set off fireworks; sacks, picks and safeties shake the camera and flash the screen; the first-down line blinks where the chains moved.
- Celebration animations after the whistle: the scorer spikes it and throws his arms up, teammates jump, the sacker flexes, first downs get the point downfield, and drops, picks and TDs allowed get hands on the helmet.
- The lobby's team-name box is now a highlighted "NAME YOUR TEAM" panel above the sides, the cursor starts in it, and it pulses while empty.

## Milestone 6: items and the shop, step 1 — built 2026-12-16, waiting for play-testing
- Shop on top of the play-calling screen, play cards below (Tab / Y or up from the top row moves between them). Money for doing well, one item slot, the item button (I / LB). Details in GAME_DESIGN.md, "Items and the shop".
- Items: gun, smoke, mines ×3, motorbike, pig, skateboard, piggyback.
- Gore (user request): blood spray and pools, gibs, headshots take the head off with a neck fountain, mines send people cartwheeling with a scorch mark. Pools stay on the field; gibs are swept up at the next snap.
- New sounds: gunshot, ricochet, splat, explosion, smoke hiss, mine plonk, cash register, a motorbike rev, pig oinks, skateboard roll.
- New animations (Blender script): Ride, Piggy, PiggyRun, Aim. Mounts are low-poly boxes built in the browser (client/mounts.ts); move them to Blender if they need more detail.
- The computer shops and uses items (its own rules, in `cpuShop` / `cpuItems`).
- Blocking after the catch fixed (user report): receivers and backs now pick up the nearest threat to the ball carrier they can reach, re-pick every half second, and run at pursuit speed to get there; defenders not already blocked can be blocked again once the ball's out. CPU vs CPU: WR/RB blocks after a catch went from about 0.1 to 0.35 per catch.
- Clock (user request, a trial): 2-minute quarters with no runoff between plays; 30 s to shop and pick a play. Measured CPU vs CPU: about 137 plays a game (was ~66) and scores around 40–50 each (was 6–20), because a play only takes ~3.5 s of clock. 1-minute quarters with no runoff would be about the old length. User's call 2026-12-16: 1:30 quarters (about 100 plays and 20–40 points a team, CPU vs CPU).
- Testing: `AF_CASH=5000 npm run dev` starts both teams with $5000 to try the shop.

## Milestone 7: items, step 2 — built 2026-12-16, waiting for play-testing
- User changes: no limit on guns; the motorbike costs $300.
- New items: lasso ($200), grease ($75), decoys ($150), body armour ($150, automatic), sticky gloves ($100, automatic, works for picks too; retired 2026-12-16 as too strong, code kept but out of the shop and CPU shopping), bodyguard ($175). Details in GAME_DESIGN.md.
- Shop is now two rows of seven, smaller cards. New pixel icons for the six items.
- Later on 2026-12-16: shop grouped into SPEED / SUPPORT / ATTACK / TRICKS sections, each sorted by price; play-call clock switched off for now (PLAYCALL_CLOCK); sideline ground layers (track, apron, bench areas, border lines) now drawn bottom-up in a fixed order so they no longer flicker through each other when the camera moves.
- Drawn on the field: decoys (copies of the carrier with a ball; see-through to their own side), the bodyguard (a big man in a black suit), the lasso rope flying out and then tied round the man, grease puddles.
- New sounds: lasso whirl and snag, squelch, slip, poof, armour clang, bodyguard grunt.
- The computer buys and uses all of them.
- Not in client prediction yet: being tied up, held by a bodyguard or sliding on grease is corrected from the server (a little rubber-banding on your own player in those moments).

## Later, if it runs well
- More players per side, up to 11-on-11.
- More plays.
- Anything else we agree on.
