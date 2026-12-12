# Arcade Football — Game Design

Working title. An original arcade football game for two players online, in the browser, with a PlayStation 1 look. Inspired by arcade football and Madden-style play calling, but it uses no real teams, players, logos or art from other games.

## Pillars

- **Fast, simple and physical.** 7-on-7, short play-calling screens, big hits.
- **You always have the ball on offense; the computer helps on defense.** You never have to steer more than one player.
- **PS1 look throughout.** Low-poly models, small nearest-filtered pixel textures, flat shading and choppy animation.
- **Easy to share.** It runs in a browser; one of you hosts the server and shares the port with ngrok or Cloudflare.

## Modes

| Mode | Who plays |
|---|---|
| Online versus | You against your friend, one team each. |
| Versus CPU | You against the computer, for testing and practice. It runs on the same server code, and the CPU takes the second team. |

## Field and scale

- Real scale: 1 world unit = 1 yard. A 100-yard field, two 10-yard end zones, 53⅓ yards wide.
- Players are about 2 yards tall (6 ft).
- Arcade speeds: base run about 7 yd/s, turbo about 9.5 yd/s. These get tuned in play-testing.
- 7-on-7 can feel empty on a full-width field. If it does, we can narrow the field. That's a tuning decision, not a design change.

## Rules

- **Downs:** 4 downs to gain 10 yards.
- **Game length:** four 3-minute quarters. The clock runs while a play is live, and 10 seconds run off between plays (Blitz-style). No runoff in overtime.
- **Scoring:** touchdown 6, extra point kick 1, field goal 3, safety 2.
- **Kicking:** kickoffs (from your own 35; a ball kicked out of the end zone comes out to the 25), punts, field goals and extra points. All use the kick meter (see Kicking).
- **One penalty: delay of game.** A human offense has a 20-second play clock after the huddle; running it out costs 5 yards (half the distance near the goal). Late hits are legal (see Late hits).
- **Start of game:** a random team receives the opening kickoff. The other team receives to start the second half.
- **Play clock:** 15 seconds to pick a play. If time runs out, the play shown on screen is used.

## Teams

Two fictional teams, with names and colours still to come. Each team has 7 players:

- **Offense:** QB, centre, 2 linemen, RB, 2 WR. Formations can swap the RB for a third receiver or a tight end.
- **Defense:** 3 down linemen, 2 linebackers, 2 defensive backs. Formations can move players around, for example a nickel look with 3 DBs.

## Play calling

- Both players pick their play at the same time, and neither sees the other's pick.
- **Offense:** in tabs. PASS: Slant & Go, Curls, Post & Out, Crossers, Quick Slants, Screen, Flood Right, Hail Mary. RUN: HB Dive, HB Sweep, Toss Left, Counter, Off Tackle, QB Draw. SPECIAL: Punt, Field Goal (always available).
- **Defense:** Man, Zone, Blitz, Goal Line, Press Man, 3 Deep, Corner Blitz, Prevent, plus Punt Return and Field Goal Block. Those two are picked automatically when the offense lines up to kick.
- **Play the ball (defense):** a button for a human defender with a pass in the air. It switches to the defender nearest the landing spot if yours is more than 5 yards away, and he's "up" for 0.7 s. In that window he reaches 2 yards and only has to get there about as soon as the receiver; 45–75% interception chance by distance, otherwise broken up. The computer's defenders don't use it.
- Each play is a diagram: player positions plus a route or assignment for each player. Plays are data files, so adding more later means writing data, not code.

## Control: offense

- You start as the **QB**. You snap the ball with the snap button.
- **Passing:** each eligible receiver shows a button icon. Press that button to throw to him; the ball is led toward where he's running. Tap it for a high, soft lob; hold it and the QB winds up (up to half a second) and throws a flat, fast bullet. Once the ball is caught, **you control the receiver.**
- **Running plays:** after the handoff, **you control the runner.** You can also keep the ball and run with the QB.
- **Computer-controlled teammates:** linemen block to protect the QB, or open lanes on runs. Receivers run their routes. When the play becomes a run, everyone without the ball blocks.

## Control: defense (Madden-style)

- You pick the defensive play. Once the ball is snapped, **the computer controls all 7 defenders, including the one you have selected.**
- **Pressing any movement input takes over your selected player.** From then until you switch, the computer stops controlling that one player.
- The **switch button** picks the defender closest to the ball. The computer takes back the player you left. You stay in control of the new player as soon as you move.

### Defensive AI

- **Defensive line:** goes after the ball. It rushes the QB, then chases the runner after a handoff.
- **Man coverage:** each defender follows his receiver's route with a short reaction delay. When the ball is thrown, he breaks toward it to knock it away or intercept.
- **Zone coverage:** each defender guards an area and picks up any receiver who enters it. He breaks on the ball when it's thrown.
- **Blitz:** the linebackers or DBs named in the play rush the QB.
- **Pursuit:** after a catch or a handoff, every defender takes an angle to cut off the ball carrier.

## Player moves

| Move | Who | What it does |
|---|---|---|
| Turbo | Anyone you control | Sprint. A short stamina bar refills when you let go. |
| Juke | Ball carrier | Quick sidestep. If a tackler is close, it can make him miss. |
| Spin | Ball carrier | Spin move. Slower than a juke, but better at breaking a tackle you're already in. |
| Dive | Ball carrier | Dive forward for extra yards; this ends the play. |
| Tackle / dive tackle | Defender you control | Lunging tackle with longer reach. If you miss, you're on the ground for a moment. |

Computer-controlled defenders tackle when they touch the ball carrier. Whether the tackle sticks depends on speed, angle, and whether the carrier is juking or spinning.

## Late hits

For about **1 second after the whistle**, a defender you control can hit a downed player for a big knockdown animation. No penalty, and it doesn't change anything in the game. It's just for fun.

## Kicking

(Built in Milestone 3. The meter runs in the browser; see ROADMAP for the rules details chosen.)

Kicks use a two-press timing meter, shown as an arc under the kicker (see the Madden reference image):

1. **Press to start.** The power needle sweeps up the arc.
2. **Press again to set power.** It sets the distance.
3. The needle sweeps back. **Press a third time to set accuracy.** Stopping in the centre zone goes straight; early or late hooks the ball left or right.

| Kick | Aiming |
|---|---|
| Kickoff | Choose a direction before the meter starts. |
| Punt | Same as a kickoff. |
| Field goal / extra point | Aim at the posts; accuracy decides whether it's good. |

The computer kicker (versus CPU) presses with a small random timing error.

## Versus CPU: the computer's extra brains

The defensive AI is already needed for online play. Playing against the computer also needs:

- **Play calling,** for both offense and defense, based on down, distance, field position and score. It also makes the 4th-down decision: punt, field goal, or go for it.
- **QB AI:** drop back, read receivers in order, throw to the most open one, and throw it away or scramble under pressure.
- **Ball carrier AI:** follow blockers to the gap, then head for open field. It also makes kick returns.
- **Kicker AI:** meter timing with a small error.

## Online

- **Server-authoritative:** one Node server runs the game for both players at 30 ticks a second, including all the AI. The browsers send inputs and draw what the server reports.
- **Smoothing:** your own controlled player moves straight away on your screen and is corrected by the server. Everyone else is drawn about 100 ms behind, so their movement looks smooth.
- **Joining:** the host creates a room and the friend joins with the link or the 4-letter room code. Both pick a side and ready up.
- **Camera:** always behind the offense, whichever side you're on, so you can read the routes.
- **Sharing:** the server listens on one port. Share it with ngrok or a Cloudflare Tunnel.

## Art and audio

- **Players:** about 500-triangle bodies built by Blender scripts and exported as glTF. Team look comes from texture and colour swaps. Linemen use a stockier version of the body.
- **Animations:** keyframed by Blender scripts and played back at about 12–15 fps for the PS1 feel. List: stance (3-point, QB under centre, upright), run, sprint, throw, catch, handoff, block, tackle, get tackled, dive, juke, spin, kick, get up, late-hit knockdown. Mixamo is a fallback if the scripted ones look bad. It needs an Adobe login, so you would upload the model yourself.
- **Stadium:** field with pixel-art yard lines and numbers, end zones, goalposts, simple stands, crowd as flat sprites.
- **Sound:** synthesised with WebAudio at runtime (client/sound.ts), no sample files. Cues fire when the display reaches the snapshot that caused them.
- **Look:** nearest-filtered textures of 64×64 px or smaller, flat shading, low-resolution rendering scaled up. Optionally the PS1 vertex wobble (Sniper Arena already has one to borrow).

## Tech

- **Client:** TypeScript, Vite, three.js. Keyboard and Gamepad API.
- **Server:** Node, TypeScript, `ws`.
- **Shared code:** game rules, physics, AI and play data are shared between server and client in `shared/`. The client only draws, takes input and smooths movement.

## Controls (draft)

| Action | Keyboard | Gamepad |
|---|---|---|
| Move | WASD | Left stick |
| Turbo | Shift | Right trigger |
| Snap / start kick meter | Space | A |
| Throw to receiver 1 / 2 / 3 | J / K / L | A / B / X *(before the throw only)* |
| Juke / Spin / Dive | J / K / L | X / B / A *(ball carrier)* |
| Switch player | Tab | B *(defense, before contact)* |
| Tackle / dive tackle | Space | A *(defense)* |
| Pick a play | Arrow keys + Enter | D-pad + A |

Buttons change meaning with context, as in Madden. The exact mapping will be tuned once it's playable.

## Still to decide (not blocking Milestone 1)

- Game title and team names and colours.
- Fumbles: yes or no? *Default for now: no.*
- Overtime: *default for now: one untimed period, first score wins.*
- 2-point conversions: *default for now: extra point kick only.*
- Music: you make the music in Ableton, if you want to.
