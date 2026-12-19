# Kitefall

[**Play in your browser**](https://kitefall.coralwaycapital.com/) · [Download the offline game](https://github.com/coral-way-capital/kitefall/releases/latest/download/Kitefall.html) · [Watch 35 seconds of gameplay](https://github.com/coral-way-capital/kitefall/releases/latest/download/Kitefall.mp4) · [Trick handbook](TRICKS.md)

![Kitefall, a 3D kiteboarding game with 114 tricks, a World Tour and multiplayer](public/poster.webp)

Launch off the Gulf chop at Progreso, throw a KGB in Taíba Lagoon or race five friends between the gates at sunset in Los Lances. Kitefall is a Three.js kiteboarding game with a fixed-step simulation, articulated riders and a shared set of judging rules for solo and online competition.

## Your first two tricks

**Megaloop** · Pick Big Bay in the location menu and start Free ride. Hold **Space** for about 0.8 seconds. Release when the edge meter lights up, then tap **Shift** early in the climb. Add **E** a beat later to try a Megaloop Boogie. A late loop on descent can soften a landing.

**KGB** · Pick Freestyle at Progreso or Taíba Lagoon. You start unhooked. Hold **Space** for a little over half a second and release. Tap **Q** just off the pop, then **F** as the board comes overhead. Watch for the bar to change hands.

Open **Trick book** with **K**. Search all 114 lessons, save favorites, filter out landed moves or jump between the timing marks on a demonstration. Each demo sends the actual inputs through the game. Choose **Practice** for live cues and a correction after a missed move. Tap **V** to slow the airborne part to ½ or ¼ speed. Use **Y** to try another lesson.

See the [move-by-move input sequences](TRICKS.md) for grabs, spins, one-foot tricks, board flips, contraloops, S-loops, megaloops, powered passes and combinations. These timings are designed for a sports game.

![A double megaloop over Big Bay, seen from the water](docs/megaloop.webp)

## Play with friends

1. Open [Multiplayer](https://kitefall.coralwaycapital.com/?play=play) and pick a nickname, discipline, spot and kit. Up to six riders share the water.
2. Use **Quick match** for a public lobby. Choose **Private heat** for a single event, or **Triple Crown** for all three disciplines at one spot. Send friends the invite link or six-character code.
3. The host starts the heat. You can start solo for a ranked attempt. The online clock runs while menus are open. After finishing Kitecross, watch other riders with **N**.
4. In Triple Crown, everyone votes to advance. The first six places earn 10, 7, 5, 3, 2 and 1 points. Ties share a place. A DNF or zero score earns nothing. The highest three-event total wins.

![Two riders in a private Progreso freestyle heat after landing a KGB and S-Bend](docs/progreso.webp)

Each [Weekly Cup](https://kitefall.coralwaycapital.com/?play=ranks) highlights a different spot and discipline. Weekly boards reset at 00:00 UTC on Mondays. All-time boards keep the strongest personal bests. The server judges controls at 60 Hz. All competitors use the same spot-specific kite and assistance. No account is required.

**Privacy** · Use a nickname you are comfortable displaying. Qualifying results are public, including results from private rooms. Replay sharing starts off. Opt in before joining if you want others to watch and challenge your best run. Replay data contains in-game controls. Withdraw shared runs in Leaderboards from the same browser. Clearing browser storage can break access to your profile. A downloaded copy cannot be recalled. See [hosting and retention details](server/README.md).

## Ride offline

Open the downloaded **Kitefall.html** in a WebGL 2 browser. The file contains the entire solo game, artwork, fonts and audio synthesizer. The multiplayer button opens the hosted game. Local progress is specific to the browser and site or file location. In private windows or with storage blocked, it may last only until the tab closes.

**Move your progress** · In your original browser, open **Records → Transfer progress → Save file**. On the new device or site, select **Open file**, review the totals and tap **Merge into my records**. The game keeps your best results, fastest times and strongest medals. It combines learned tricks and favorites and takes the higher count for landings and crashes. The file stays on your device.

The [previous address](https://coralwaycapital.com/kitefall/) and [new game site](https://kitefall.coralwaycapital.com/) share heats and leaderboards. Each keeps its own browser profile. To withdraw a replay, use the browser and address that originally shared it. Online credentials, settings and race ghosts stay out of the transfer file.

| Mode | Challenge |
| --- | --- |
| World Tour | Ride 12 stops against three computer rivals. Collect gold and a bonus goal at every venue for 144 points. Start with El Playón Open in Progreso. |
| Free ride | Explore, switch tack, try new moves or chase height and hang time. End the session from the pause menu for a recap. |
| Big air | Two minutes to score your three best hooked jumps. The solo target is 7,500 points. |
| Freestyle | Ninety seconds to land three different unhooked moves. A better repeat replaces its earlier score. The solo target is 5,500. |
| Kitecross | Clear 12 gates in under two minutes, including three jump barriers. Each miss adds five seconds. Race your best line at each spot. |

An airborne jump at the horn can still score. Clean landings build a multiplier up to 3×. Repeating a trick reduces its value. Return the board to your feet before touchdown. A late rotation, missed pass, failed catch or hard impact can cost the jump.

## Controls

The board starts planing automatically. Touch players use a steering stick and the labeled trick buttons.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Carve left or right | A / D or ← / → | Left stick horizontally |
| Raise or dive the kite | W / S or ↑ / ↓ | Left stick vertically |
| Load the edge and release to jump | Space | A |
| Loop the kite | Shift or L | Right trigger |
| Back roll / front roll | Q / E | Left / right bumper |
| Backside / frontside spin | Z / X | Right stick left / right |
| Grab | Hold G | Hold X |
| Remove the board, release to replace | Hold B | Hold Y |
| Unhook or hook in on the water | U | Left trigger |
| Pass the bar while unhooked | F | B |
| Switch tack | T | D-pad left |
| Change camera | C | D-pad up |
| Replay the last jump | R | D-pad right |
| Trick book | K | D-pad down |
| Pause | Esc or P | Start |

Hold a direction while grabbing, removing the board, looping or passing to change the move. Tap a spin for 180° or hold to keep turning. **H** hides instruments and **M** toggles audio. In the main menu press **G** for the gear studio, **T** for World Tour, **K** for the trick book or **O** for multiplayer.

## Riding gear and cameras

Press **G** on the title screen to open **Gear studio**. Choose one of eight colors and turn the rider by dragging. Select **Jersey** or **Board** and tap **Flip** to see the reverse. Each Progreso partner has its own sleeve patch. Instituto Tropical is also on the board and Yuckite appears on both sides of the canopy. The Coral Way Capital jersey has a chest print and a single mark across the back.

While riding, press **C** once from **Chase** to get down to **Waterline**. Cycle through **Wide**, **Rail**, **Helmet**, **Lines** and **Wingtip**, then choose **Canopy** to look down at the kite and rider together. **Drone** follows a pack through the gates. Touch players can tap the camera button.

![On the water in Progreso, a board off, a sunset race and the canopy from above](docs/kit.webp)

**Replay** · Press **D** for automatic camera cuts and speed changes. Use **Space** to pause, **← / →** to step, and drag to orbit. Scroll or pinch to zoom. Download a PNG or record a full jump with sound in browsers that support canvas recording. Use **↑ / ↓** to skip between highlights in shared replays. Select **Ride card** on the results screen to save a 1080 × 1350 image with a real action frame and your score.

## Read the water

| Spot | Base wind | Standard kite | Conditions |
| --- | ---: | ---: | --- |
| Progreso, Mexico | 26 kn | 10 m² | Gulf chop and sea breeze off El Playón in Yucatán |
| Taíba Lagoon, Brazil | 24 kn | 10 m² | Flat water for powered freestyle |
| Big Bay, South Africa | 36 kn | 8 m² | Steep chop and rolling kickers for height |
| Los Lances, Spain | 29 kn | 9 m² | Small swell and fast reaches at sunset |

Select a location at the upper left to change the spot or kite size. Small kites turn faster. Large kites offer more lift until gusts overpower the edge. Release on a rising wave face when the kicker cue appears. For manual control, turn kite assist off in Settings, raise the kite late in your edge load and ease it down as you land. Keep the kite lower for an unhooked pass.

Kitefall uses stylized physics, fictionalized coastlines and simulated winds. Real-world kiteboarding requires qualified instruction and suitable conditions.

## Development

Use Node.js 22.23.4 or 24 with npm. The multiplayer judge uses Node's built-in SQLite module. The browser and server build from the same TypeScript simulation.

```sh
npm ci
npm run build
HOST=127.0.0.1 npm start
```

Open [localhost:3000](http://127.0.0.1:3000/). Use `npm run dev` in another terminal for client development. Rebuild and restart the server after physics changes. `npm run stage` writes a separate preview to `.preview/`.

```sh
npm test
npm run test:server
npm run test:browser
npm run test:features
npm run test:transfer
npm run test:audio
npm run test:online
npm run test:series
```

Browser tests use Playwright with system Chromium, `CHROMIUM_PATH` or Playwright's installed Chromium. The solo suites control the frame clock. The network suites run real timed heats in two isolated browser profiles against a temporary local database. See [server operations](server/README.md) and [deployment and rollback](deploy/README.md).

## Partners and credits

Kitefall is presented by [Coral Way Capital](https://coralwaycapital.com/). Our local Progreso sponsors are [Instituto Tropical Kite Beach Club](https://www.yuckite.com/precios#:~:text=Instituto%20Tropical) and [Yuckite](https://www.yuckite.com/). Open **Kit partners** from the gear studio or the podium to visit a club or get in touch with Coral Way Capital. Links open on request. They carry no rider name, room code or score.

The [footage study](FOOTAGE.md) identifies the 13 reference videos. The [artwork notes](ARTWORK.md) cover the original illustrated title screen and partner marks. Three.js renders gameplay. Web Audio synthesizes the sound. The standalone HTML contains the Three.js MIT license and SIL Open Font Licenses for Anton, Archivo and Inter.
