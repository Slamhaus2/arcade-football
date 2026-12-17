# Arcade Football

An online 7-on-7 arcade football game with a PS1 look, played in the browser. Design: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md). Plan: [docs/ROADMAP.md](docs/ROADMAP.md).

## Run it

```sh
npm install
npm run dev        # http://localhost:3100, reloads when you change code
```

For a faster production build: `npm run build`, then `npm start`. Use `PORT=xxxx` to change the port. The page and the game connection share that one port, so `ngrok http 3100` or a Cloudflare Tunnel shares the whole game.

## Play online

1. Run the server and share the port (`ngrok http 3100`, or a Cloudflare Tunnel).
2. Open the public URL, pick **CREATE ONLINE GAME**, and send your friend the link (COPY LINK) or the 4-letter code.
3. Your friend opens the link (or types the code and presses JOIN). Either of you can click the open side to switch HOME/AWAY. Press READY; the game starts when you're both ready.

If a connection drops, the game pauses and the page reconnects by itself, back into the same seat (a refresh does the same). After 60 seconds away, the computer takes over that team until the player comes back. **Esc** (or **Start**) opens "leave this game?"; leaving hands your team to the computer.

`npm run nettest` checks rooms, reconnects and the computer takeover against a running server (see the top of `scripts/net-test.ts`). For trying the feel under lag, `LAG_MS=80` on the server fakes 80 ms each way.

## Controls

The game opens with a kickoff. After a touchdown you choose: kick the **EXTRA POINT** (1 point) or **GO FOR TWO** (one pass or run play from the 2), then kick off. Four 1:30 quarters: the clock only runs during plays. After the huddle you have a 20-second play clock to snap (it shows for the last 10); run it out and it's **delay of game**, 5 yards. The menus work with the gamepad too (stick/D-pad, A to pick; on the leave screen B or Start goes back to the game).

| | Keyboard | Gamepad |
|---|---|---|
| Pick a play (no time limit) | Arrows/WASD + Enter, or 1–8 | Stick or D-pad + A |
| Shop (top of the play-call screen) | Up or Tab to get there, arrows/WASD to browse, Enter to buy | Up or Y, stick, A |
| Use your item (armour works on its own) | I | LB |
| Offense play tabs (PASS / RUN / SPECIAL) | Q / E | LB / RB |
| Pause (vs computer) / leave the game | Esc | Start |
| Sound on/off | M (title screen: SOUND button) | — |
| Snap | Space | A |
| Move | WASD or arrows | Left stick |
| Turbo | Shift | RT or RB |
| **Passing:** throw to receiver 1 / 2 / 3 (tap = lob, hold = bullet) | J / K / L | A / B / X |
| **Kicking:** aim (kickoffs and punts) | A / D | Left stick |
| **Kicking:** start the meter, set power, set accuracy | Space ×3 | A ×3 |
| **Running:** juke / spin / dive | J / K / L | X / B / A |
| **Kick return in your end zone:** take a knee (touchback) | L | A |
| **Defense:** take over your selected player | any movement | left stick |
| **Defense:** switch player | Tab | B |
| **Defense:** dive tackle | Space | X (Square on PlayStation) |
| **Defense, pass in the air:** play the ball (go up for the pick) | K | Y |

Each receiver shows his throw button over his head. Tap it for a high, soft lob; hold it and the QB winds up and fires a bullet. A lob is better deep, a bullet into a tight window. PUNT and FIELD GOAL are always on the SPECIAL tab. With a pass in the air on defense, press play-the-ball just before it comes down: if your man isn't near the landing spot you jump to the defender who is, and he goes up for it (closer = likelier to pick it off; too early or too late and he misses his window). After a catch or a handoff you control the ball carrier. The camera sits behind the offense; when the other side gets the ball (a kick return or an interception) it swings round behind the runner. On defense the computer runs everyone, including your selected player (blinking white ring), until you move; then the ring turns yellow and he's yours. Late hits land in the second after the whistle. Catch a kickoff in your end zone and you can run it out or take a knee for a touchback at the 25. Wide-open receivers almost never drop it; contested catches are harder, and a catch only counts in bounds. A spinning arrow in team colour marks whoever has the ball. Field goals and extra points keep the camera behind the kicker.

## Shop and items

The shop sits at the top of the play-call screen. Each team starts with $100 and holds one item at a time: buying another replaces it, and it stays until you use it. Against the computer, the other team shops and uses items too.

| Section | Items |
|---|---|
| SPEED (mounts) | Skateboard $125 (free turbo, slidy), Piggyback $150 (slow, takes one tackle for you), Pig $200 (fast, mind of its own), Motorbike $300 (fastest, turns like a bus) |
| SUPPORT | Armour $150 (stops one bullet or mine, automatic), Bodyguard $175 (an extra blocker all play) |
| ATTACK | Grease $75 (they slip), Mines ×3 $150 (stay on the field, hurt only the other team), Lasso $200 (ropes the ball carrier on defense), Gun $400 (one shot, out for the play) |
| TRICKS | Smoke $125 (they get lost in it), Decoys $150 (ball carrier only: three fakes run off) |

**Earning money.** Offense: first down $100, a gain of 20+ yards $75 extra, touchdown $200, two-point conversion $100, field goal $100 (the extra point kick pays nothing). Defense: sack $125, interception $200, turnover on downs $150, no gain or a loss $75, incompletion $25. A safety pays $200. After each play, the team that's behind gets $5 per point behind, up to $50.

## Layout

| Folder | What's in it |
|---|---|
| `shared/` | The game: rules, movement, AI, plays, items. Runs on the server. |
| `server/` | Web server plus a game room per connection, running at 30 ticks a second. |
| `client/` | three.js rendering, PS1 effects, input, HUD. |
| `tools/blender/make_player.py` | Builds `public/models/player.glb` (mesh, rig and animations). Rebuild with `npm run model`. |
| `scripts/` | `npm run simtest` checks the rules over hundreds of simulated plays. `npm run balance` prints yards per play type. |

## Tuning

Speeds, turbo and pass speed are in `shared/constants.ts`. Plays are data in `shared/plays.ts`; item prices, the shop layout and payouts are in `shared/items.ts`. Blocking and tackle odds are in `shared/game.ts`, and computer behaviour is in `shared/ai.ts`. After changing them, run `npm run balance` and compare the numbers. To try the shop with plenty of money, start the server with `AF_CASH=5000` (both teams start with that much).
