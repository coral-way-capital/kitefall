# Kitefall

Ride Big Bay in 36 knots, learn powered handle passes at Taíba Lagoon, or race your best run at sunset in Los Lances. Kitefall is a 3D kiteboarding game built with Three.js.

**[Download Kitefall.html](https://github.com/coral-way-capital/kitefall/releases/latest/download/Kitefall.html)** · [35-second gameplay video](https://github.com/coral-way-capital/kitefall/releases/latest/download/Kitefall.mp4) · [Controls](#controls) · [Footage study](FOOTAGE.md)

Open the downloaded **Kitefall.html** in a browser with WebGL 2. The entire game, including the fonts, artwork and audio synthesizer, fits in that file. You can move it to another computer and play offline. Settings and records stay in the browser that saved them. In private windows or with local storage blocked they may last only until the tab closes.

![Inverted rider 12 metres above Big Bay with the kite diving through a megaloop](docs/megaloop.webp)

## Your first jump

Pick **Free ride**. The board starts planing automatically. Hold **Space** for about 0.8 seconds. Release when the meter lights up, then tap **Shift** as you rise. For a Megaloop Boogie, add **E** a beat after Shift. Try **Big Bay** for more height.

For powered freestyle, select **Freestyle** or tap **U** on the water. Hold **Space** for about half a second and release. Tap **Q** right off the pop, then **F** as the board comes overhead to try a KGB.

Press **K** to study all 18 moves. Each demonstration uses the same simulation as the ride. Change the playback speed, pause, drag the time bar, switch cameras, then choose **Practice**. Land a move to earn its check mark.

## Sessions

| Mode | Challenge |
| --- | --- |
| Free ride | Explore, link tricks, practice or chase height and hang time. Choose End session from the pause menu for a recap. |
| Big air | Two minutes. Score 7,500 points across your three best hooked jumps. |
| Freestyle | Ninety seconds. Score 5,500 across three different unhooked moves. A better repeat replaces its earlier score. |
| Kitecross | Clear 12 gates within two minutes, including three jump barriers. Each missed gate adds five seconds. Race the cyan ghost of your best run at the same spot. |

A jump already in flight when a heat ends can still score. Clean, committed landings build a multiplier up to 3×. Repeating the same trick reduces its value. Let go of the board-off control in time to get both feet back in the straps. A late rotation, missed pass, missed catch or hard impact can cause a wipeout.

## Controls

The game adapts its hints to keyboard, touch and standard gamepads. The left stick controls board and kite. Touch screens also have on-screen trick buttons.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Carve left or right | A / D or ← / → | Left stick horizontally |
| Raise or dive the kite | W / S or ↑ / ↓ | Left stick vertically |
| Load the edge and release to jump | Space | A |
| Loop the kite | Shift or L | Right trigger |
| Back roll / front roll | Q / E | Left / right bumper |
| Hold a tail grab | G | X |
| Remove the board, release to replace it | B | Y |
| Unhook or hook in on the water | U | Left trigger |
| Pass the bar while unhooked | F | B |
| Switch tack | T | D-pad left |
| Change camera | C | D-pad up |
| Replay the last jump | R | D-pad right |
| Trick book | K | D-pad down |
| Pause | Esc or P | Start |

**H** hides the display. **M** toggles sound. In replay, use **Space** to pause, **← / →** to step through frames, drag to orbit and scroll or pinch to zoom. The download button saves a clean PNG. Browsers with canvas recording can also save a video at the selected speed, with game sound if enabled. The browser chooses a compatible recording format.

## Read the water

- **Taíba Lagoon, Brazil** has flat water and a 24-knot base wind. The default 10 m² kite gives low, powered freestyle approaches.
- **Big Bay, South Africa** has 36 knots and heavy chop. The 8 m² kite turns fast. Release on the cyan kicker cue for extra lift from a rising wave face.
- **Los Lances, Spain** has a 29-knot base wind, a 9 m² kite, and sunset light over Tarifa.

Select the location at the upper left to change spot or kite size. Small kites complete a loop sooner. Large kites offer more lift until strong gusts overpower the edge. Settings include manual kite control, five camera views, board speed units, kit color, music and graphics quality. Start with Adaptive graphics.

With **Kite assist** off, maintain speed with the kite low, send it high near the end of your edge load, then ease it down as you approach the water. Aim the board along the direction of travel. For unhooked tricks, keep the kite low so the lines can go slack during the pass.

Kitefall is a sports game with assisted controls, stylized physics and fictionalized coastlines. Its controls and launch timings are designed for play.

## Development

The source uses TypeScript, Three.js and Vite. The simulation advances at 60 Hz independently of rendering. The rolling recorder retains the last and best clips, and each spot stores a compressed race path. The GPU surface and CPU wave sampler use the same wave field.

Use a recent Node.js release with npm. From this directory run the following commands.

```sh
npm ci
npm run dev
```

To build the standalone game at **dist/index.html** and run the tests, use the following commands.

```sh
npm test
npm run build
npm run test:browser
```

The browser test uses Chromium through Playwright. It looks for a system installation at `/usr/bin/chromium`, accepts `CHROMIUM_PATH`, or uses Playwright's installed Chromium. It loads the built HTML directly, checks for network requests and exercises gamepad input, trick recognition, timing, saved results and race ghosts. The automated browser tests use a controlled frame clock. The demonstration clips and race routes are also covered by deterministic simulation tests.

## Credits

The [footage study](FOOTAGE.md) links to all 13 videos and identifies the sequences that informed the game. The title illustration came from the built-in ImageGen tool using the [documented prompt](ARTWORK.md). The game draws its other scenes in Three.js and creates its audio with Web Audio. The standalone HTML contains the Three.js MIT license and the SIL Open Font Licenses for Anton and Inter in the `third-party-notices` template.
