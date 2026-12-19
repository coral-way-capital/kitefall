# Footage study

I studied sampled sequences from ten popular kiteboarding videos before building the game. The study used frames distributed through each video, then closer sequences around selected moves. The time links below open the original footage on YouTube. The approximate view counts are snapshots from the research, rounded to give a sense of reach.

## Big air

| Video | Views | What shaped the ride |
| --- | ---: | --- |
| [YES WE LOVE KITEBOARDING, 9:25](https://www.youtube.com/watch?v=AyeWJYT_AYI&t=565s) | 1.93M | The rider picks the board up by the handle, rotates and returns both feet to the straps before impact. In the game you hold and release the board-off control. |
| [Jumping Over a Massive Ship, 6:08](https://www.youtube.com/watch?v=kJiglBCd618&t=368s) | 1.40M | The ship and chop give the jump scale. Distant boats, shoreline buildings and individual riders provide depth cues during flight. |
| [Extreme Kiteboarding in Pumping Conditions, Red Bull King of the Air 2016, 0:35](https://www.youtube.com/watch?v=obuKJB8O1lk&t=35s) | 1.25M | Watch the canopy dive relative to an inverted rider. The game tracks kite elevation, inversion time and the recovery through the catch. |
| [The Highest Kitesurfing Jump, 0:47](https://www.youtube.com/watch?v=jkw613FhcBs&t=47s) | 498K | A long float contrasts with a short, loaded takeoff. The camera follows height and leaves a visible horizon to judge descent. |
| [9 Minutes of Megaloops POV, Ruben Lenten, 7:14](https://www.youtube.com/watch?v=60P3Xdr00ys&t=434s) | 224K | The hands move asymmetrically on the bar. The helmet view keeps the horizon steady as the rider loads the lines. |
| [Kiteboarding Megaloop Competition, Red Bull Len10, 4:14](https://www.youtube.com/watch?v=nD7tLxvw0M4&t=254s) | 144K | Speed through the approach, an abrupt edge release and a lateral pull give the move its shape. Timing and approach speed affect takeoff. |

## Powered freestyle

| Video | Views | What shaped the ride |
| --- | ---: | --- |
| [Experience a Freestyle Kiteboarding Paradise in 4 Minutes, 2:36](https://www.youtube.com/watch?v=lc_pLO2YEw4&t=156s) | 274K | The low kite and paired wake lines stand out against calm water. Taíba has a flatter surface and a tracking camera suited to low passes. |
| [Top 5 Beginner Unhooked Tricks, 5:16](https://www.youtube.com/watch?v=qUmD4GK5-Rk&t=316s) | 97K | A shorter load leads into a compact pop and quick rotation. Freestyle starts unhooked with a shorter charging interval. |
| [Raley Tutorial, 0:26](https://www.youtube.com/watch?v=TF2n-VEjUTE&t=26s) | 85K | Hips extend, the board trails high, then the feet fold underneath. The rider posture changes with height, slack and the onset of a pass. |
| [Learn Powered Handle Pass Tricks with Aaron Hadlow, 1:20](https://www.youtube.com/watch?v=4eYyL2rmUwE&t=80s) | 75K | The bar comes in toward the hip, travels behind the rider and changes hands. In the game a handle pass needs a low kite and time to catch the bar. |

## Additional freestyle checks during development

I reviewed three more videos while refining the double pass, for a total of thirteen.

| Video | Views | What shaped the ride |
| --- | ---: | --- |
| [Kiteboarding Is Awesome #7, 1:19](https://www.youtube.com/watch?v=yl8hiSHuhiI&t=79s) | 1.03M | A low tracking shot follows a grab, a hand moving across the back, and the board coming down flat. It gave a useful reference for the transition from a grab to a pass. |
| [5 Tips & Tricks for Riding Unhooked, 3:53](https://www.youtube.com/watch?v=E3V9kE_zpo4&t=233s) | 95K | The pop stays low, with the bar close for the landing. The first-person angle shows both hands coming back to the middle. |
| [Carlos Mario, World Champion 2016, 0:48](https://www.youtube.com/watch?v=fjQT6R8gzR0&t=48s) | 34K | The board tucks toward the hips during rotation and the legs extend as the water comes into view. This informed the knee and hip pose during a pass. |

The definitions of the [Megaloop Boogie](https://northactionsports.com/blogs/all/big-air-tricks-explained) and the [Late Back Roll](https://www.redbull.com/int-en/kiteboarding-progression-tricks-guide-megaloop) also informed the timing checks. Scoring, numerical thresholds and control assists are game design choices. The game uses original riders, equipment and environments.

## Hook, trim and bar control

The 2.2 update uses the earlier footage alongside illustrated technique breakdowns. [IKSURFMAG on unhooking](https://www.iksurfmag.com/technique/beginner/unhooking/) informed the depower strap setting, brief downwind turn and movement of the loop past the harness hook. [MACkite’s boosting breakdown](https://www.mackiteboarding.com/boosting-101.htm) informed the timing of the upward kite sweep and late bar pull.

The [raley sequence](https://www.iksurfmag.com/technique/intermediate/raley/) and [Blind Judge 3](https://www.iksurfmag.com/technique/advanced/blind-judge-3/) informed the low kite, trailing board, hip pull and exchange behind the rider. [Raley to blind with a surface pass](https://www.iksurfmag.com/technique/advanced/raley-to-blind-with-surface-pass/) helped separate the one-handed landing and regrip from an aerial handle pass.

The [Bar control comparison](https://github.com/coral-way-capital/kitefall/releases/download/v2.2.0/Kitefall-Lines.mp4) shows two simulated runs in Progreso. Both use the same wind sequence, 10 m² kite, balanced trim and takeoff time. The controls and resulting trajectories differ. All footage, sound and on-screen data in that comparison come from the game, with added captions and timing changes. The model uses normalized line pressure, slack and arm effort. Its numbers are gameplay feedback.
