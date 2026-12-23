# Ant Colony

A pixel-art simulation of an ant colony, built for elementary school classrooms. Pick one of four real species; the Florida harvester ant is the default. Every ant is simulated on her own: she has an age, a job, and a place in the nest. The colony digs real-looking tunnels and rooms, gathers seeds, raises brood, and keeps growing for as long as it has food.

## Running it

**Teachers: start with the [teacher kit](docs/teacher/README.md).** It covers setup, four 40-minute lessons for K-2 and grades 3-5, printable journal pages, an answer guide, NGSS alignment and safety notes.

Everything runs on the local computer; nothing is sent over the internet. Each [GitHub release](../../releases) has ready-made files, so no build step is needed:

| Download | Best for | How |
| --- | --- | --- |
| `ant-colony-<version>.html` | Any computer with Chrome, Edge, Firefox or Safari, including school Chromebooks | Double-click it. Works offline and can be copied to a USB stick. |
| `Ant-Colony-Setup-<version>.exe` / `Ant-Colony-<version>.exe` | Windows labs that want a full-screen app with no browser | Installer (no admin rights needed) or portable app. |
| `Ant-Colony-<version>.dmg` (Intel) / `-arm64.dmg` (Apple silicon) | Macs | Drag to Applications. |
| `teacher-kit-<version>.zip` | Teachers | The teacher kit plus a copy of the HTML file. |

The desktop apps are not code-signed. On Windows choose **More info**, then **Run anyway**; on a Mac choose **Open Anyway** in **System Settings → Privacy & Security** the first time (macOS 14 and older: right-click the app and choose **Open**).

To make a release, push a version tag (`git tag v0.9.0 && git push origin v0.9.0`); see [docs/deploy/release.md](docs/deploy/release.md). Check each release with the [smoke test](docs/deploy/smoke-test.md) before sending it to schools. The pilot and feedback process is in [docs/study/pilot-plan.md](docs/study/pilot-plan.md).

For development: `npm install`, then `npm run dev`. `npm run build` makes `dist/index.html`; `npm run desktop:dist` builds the desktop app locally.

The desktop app opens full screen, and the web version goes full screen when a colony starts. The full screen button (or <kbd>F11</kbd>) leaves full screen and goes back to it.

## Using it in class

The start screen has one green button: **Continue my colony**, or **Start a new colony** on a computer that has none. Starting a colony is one page with three choices (the ants, their home, how to begin) and a green **Start** button.

- **Watch a colony grow** is story mode: a narrator tells how a new queen founds her colony (wings off, digging, eggs, larvae, pupae, first workers, first forager, winter rest, spring). The sim runs fast between chapters and slows down for each one. Queen to first spring takes about 7.5 minutes on a fast computer, longer on a Chromebook. **New queen, no story** starts the same colony without narration.
- **Narration**: about 100 lines recorded ahead of time with the Kokoro voice af_heart at speed 0.85 (the same voice as the Spelling Tool), stored in `src/narration/clips/`. Every line is also shown as a caption. The app starts muted; the **Mute** button turns the sound on and off. Use headphones when a whole class runs it at once.
- **Visit a big colony** jumps into a 3-year-old nest with about 1,400 workers, about 25 rooms and a 1.7 m deep shaft.
- **Outdoors** or **Ant farm** (step 2 of **Start a new colony**) chooses where the colony lives. Outdoors is a slice through open ground that can grow without limit. Ant farm puts the colony in a big glass farm (1 m wide, 64 cm of sand) on a classroom desk: the view stays locked on the farm (zoom in to look closer, <kbd>0</kbd> to see it all), tunnels stop at the frame, the keeper feeds the ants, a desk clock shows the time and date (the farm starts on today's real date), the room stays warm so there is no winter rest (winter ants keep their own cycle), winged ants cannot fly away, and the colony levels off at a size the farm can hold. Good for comparing a wild nest with a captive one.
- The panel in the **upper right** shows the date, time of day, how long the colony has existed (or, for a big colony, how long the class has watched), ant counts, and a population graph. Under it are **rewind**, **pause** and **fast forward** (1× to 40×), plus a slider to look back at earlier days. Every day watched in this lesson is kept (thinned out for long runs), and up to 12 days, spread from the first day to the newest, are kept between lessons. Looking back pauses the colony and keeps the newest day until the class chooses to carry on from the past day (it asks first). While the colony rests, **Skip the winter rest** hurries to spring. The small arrow button folds the panel down to the date and time controls.
- Click any **ant** to see her age, her job and what she is carrying; the view follows her. **Her day so far** lists what she has been doing, and if she dies (or flies away) the card says so. Pointing at an ant close up shows a name tag (worker, major, queen, winged male…).
- Click any **room** to see what it is used for and what is in it.
- The **Try it** panel on the left lets the class experiment:
  - **Drop food** puts the species' food on the ground (seeds, sugar water, a dead cricket or leaves). It falls, piles up, and the diary says when a scout finds it and when it is all carried home.
  - **Weather**: *Natural* follows the seasons; *Sunny*; *Rain* (foragers go home, rain soaks into the soil cell by cell and water pools in low spots); *Cold* (a cold snap: most ants slow down and go deep, but winter ants keep foraging).
- **Lead an ant** (in the Try it panel): click an ant to pick her, then click or drag where she should go. She walks at her own speed and only where there are tunnels or open ground, and the narrator tells her adventure ("And suddenly, one little ant decided to go on an adventure!"). The queen stays inside. **Let her go** sends her back to work. Pressing and holding an ant also works. Adventure events are available to other code as `window.antSim.onGuideEvent`.
- **Queen**, **Entrance** and **Whole nest** (bottom right) move the view; **+** and **−** zoom.
- The **Notebook** holds everything there is to read about the colony, on four tabs. **Challenges** lists things to find and do (a pale new ant, the food room, a scout finding dropped food, leading an ant to the queen, a mating flight). They tick themselves off and save with the colony.
- **Notebook → Ant facts** has short readings written for grades 2 to 5, questions to explore for each species, and sources (plain citations for students; links are under *For teachers*).
- **Notebook → Chart** shows workers, eggs, larvae and pupae (each line can be turned off, and each has its own marker shape), food stored, or nest depth, with titled axes and the resting season shaded. **Download the numbers** saves a CSV table for a spreadsheet; the chart can also be saved as a picture or printed. **Diary** lists everything that happened.
- The colony saves itself every 20 seconds and when the window closes, so the class can continue next lesson with **Continue my colony**. Starting a new colony keeps the old one under **Saved colonies** (up to 24 per computer). In **Saved colonies**, **Save to a file** and **Open a colony file** move colonies between computers. Saves from older versions are upgraded, not dropped.

### Teacher settings and class links

**For teachers** on the start screen has settings saved on that computer, and builds a link that opens every computer the same way. Link parameters (they win over saved settings and are not saved):

| Parameter | Effect |
| --- | --- |
| `start=story`, `start=new`, `start=big` | Skip the start screen |
| `species=harvester`, `winter`, `fire`, `leafcutter` | Kind of ant, with `start` |
| `habitat=farm` | Ant farm instead of outdoors |
| `mode=k2`, `mode=full` | Simple screen for young children (bigger text, fewer buttons), or everything |
| `rewind=off` | Hide rewind |
| `tools=off` | Hide Drop food, Weather and Lead an ant |
| `sound=on` | Start with the sound on (the app launches muted otherwise; `narration=on` also works) |
| `maxspeed=5` | Fastest speed allowed (1, 2, 5, 15 or 40) |
| `stopday=60` | Pause on that day so the class can look together (`0` = never) |
| `outline=off` | No light rim around the ants (the rim is on by default for projectors and color-blind viewers) |
| `calm=on` | Steady light: no day and night (it is also steady at 15× and 40×, and whenever the computer asks for reduced motion) |

Keyboard: <kbd>Space</kbd> pause, <kbd>F</kbd> faster, <kbd>G</kbd> slower, <kbd>R</kbd> rewind a day, <kbd>+</kbd>/<kbd>-</kbd> zoom, <kbd>0</kbd> whole nest, <kbd>Q</kbd> find the queen, <kbd>H</kbd> entrance, <kbd>L</kbd> room names, <kbd>T</kbd> scent trails, arrows or WASD to move. Without a mouse: <kbd>N</kbd> picks the next ant (<kbd>Shift</kbd>+<kbd>N</kbd> goes back), <kbd>M</kbd> the next room, <kbd>Enter</kbd> follows, <kbd>E</kbd> leads the picked ant (arrow keys steer, <kbd>E</kbd> lets her go), <kbd>U</kbd> folds the panel. Screen readers hear what was picked; all buttons are real buttons and dialogs keep focus inside.

## The four species

| Species | What makes it different in the sim | Main sources |
| --- | --- | --- |
| **Florida harvester ant** (*Pogonomyrmex badius*) | Seed pantries, a flat sand disc with charcoal, helical shafts 2-3 m deep | Tschinkel 2004 nest casts |
| **Winter ant** (*Prenolepis imparis*) | Active in the cold and asleep all summer; no rooms in the top 60 cm; "living pantry" workers swollen with stored fat; tiny colonies of a few thousand | Tschinkel 1987; UF Featured Creatures |
| **Red imported fire ant** (*Solenopsis invicta*) | Huge colonies; a dome mound that is a sun-warmed nursery (brood is carried up on warm days); workers of many sizes; hunts prey with strong recruitment trails | Tschinkel 1988; Cassill et al. 2002; UF, Mississippi State and UC IPM extension pages |
| **Texas leafcutter ant** (*Atta texana*) | Leaves become fungus gardens in big oval rooms up to 6 m down; job follows body size, from tiny gardeners to giant soldiers; summer night foraging | Moser et al. 2006; Texas A&M AgriLife |

Every species' numbers are in `src/sim/species.ts`. In the app, **Notebook → Ant facts → Where these facts come from** links to the studies and lists which numbers are measured and which are our estimates.

**Big colonies and "each ant stands for N real ants".** A fire ant or leafcutter colony can have hundreds of thousands of workers, too many to simulate one by one. Above 5,000 simulated ants the sim halves the ants and doubles how many real ants each one stands for. The panel always shows real counts and says when this is happening.

**Not included, and why:** carpenter ants nest in wood, not soil, and army ants build no nest at all (they camp in a living ball of their own bodies), so neither fits a soil slice.

## The science behind it (Florida harvester ant)

The species is the Florida harvester ant, *Pogonomyrmex badius*, chosen because its nests are among the best measured of any ant. The main sources and what the sim takes from them:

- **Tschinkel (2004), nest casts of *P. badius*.** Shafts about 1 cm wide that spiral down as helices (shown from the side as a zig-zag) and steepen from about 20° near the surface to about 70° below 50 cm; chambers about 1 cm tall that start round and grow lobes as they are enlarged (most lobed near the top); top chambers about 5 to 6 times larger than deep ones, and larger in bigger colonies; chamber spacing growing from 2 to 4 cm near the top to 20 to 30 cm deep; seeds stored 40 to 100 cm down; brood and young workers in the bottom third; older workers near the top; older workers doing most of the digging; nest area scaling with workers^0.875 and depth with workers^0.38; and extra vertical series of chambers appearing at about 1,700, 3,200, 4,600 and 5,000 workers.
- **Aguilar et al. (2018), *Science*.** In narrow tunnels a minority of ants does most of the digging, and ants that find the tunnel face crowded often turn back ("reversal"), which keeps tunnels from clogging. The sim allows at most a few diggers at a face and has the rest give up.
- **UF/IFAS Featured Creatures and AntWiki.** Colour and size (dark rust red, about 6 to 9 mm), polymorphic workers with big-headed majors that crack seeds, a low sand mound decorated with charcoal, a midden at the edge of the disc, mass recruitment with scent trails, mating flights from June to October on afternoons after rain, and colonies living almost 20 years.

What is simplified, and said so in the app's "How this simulation is different from real life" page:

- **Time is compressed.** A day lasts 80 seconds at 1×. Ants walk at a realistic pace inside the nest but run faster on the surface, and each trip stands for many real trips. A new colony reaches about 600 workers by the fall of its second year, which is faster than real colonies.
- **The world is a 2D slice.** Rooms are lines on screen, so they are drawn longer than a true slice would show to give every ant somewhere to rest. How far a shaft leans from side to side, and how far apart extra shafts sit, are visual estimates: the nest-cast paper does not measure them.
- **Estimates, not measurements:** development times (egg about 12 days, larva 16+ days, pupa about 14 days), worker lifespan (about 260 days), egg-laying rates, and seed production. They are typical for seed-harvesting ants and were tuned so a class can watch growth.
- Predators, rival colonies and floods are not modelled; foragers just have a small daily risk outside.
- **Soil water is simplified.** The ground near the nest is a grid of 4 mm cells. Rain soaks in and drains down; damp sand holds its water above a tunnel instead of dripping in; packed mound soil and the trampled entrance let water in slowly, so it runs off into low spots. Moist soil is quicker to dig, and dry sand near the surface sometimes crumbles from a tunnel ceiling (fire ants dig at least twice as deep in moist sand as in dry sand: Monaenkova et al. 2015). The soak-in and drying rates are estimates for sandy soil.

## How it is built

- TypeScript, Vite, Canvas 2D. No game engine. The production build is one self-contained `index.html`.
- `src/sim/`: the simulation. It is plain data so it can be copied for rewind and saved to IndexedDB.
  - `world.ts`: an unbounded world of 64×64 soil chunks created only where ants dig, with copy-on-write so rewind snapshots share undug soil.
  - `nest.ts`: tunnels and rooms as a tree of walkable paths, shaft helix geometry, room placement and the growth targets from Tschinkel (2004).
  - `species.ts`: every number that differs between the four species, and which are measured.
  - `calendar.ts`: the clock, the seasons and when the colony rests. `soil.ts`: rain and damp soil. `interact.ts`: food drops, weather and leading an ant.
  - `sim.ts`: individual ants (task choice by age, location and colony need; walking with crowding in tunnels; digging, foraging with scent trails, storing seeds, nursing, undertaking), brood development, food, weather, seasons and mating flights.
- `src/render/`: procedural pixel art. Soil strata, pebbles and tunnels are drawn from formulas into cached tiles with zoomed-out levels of detail; ants are drawn pixel by pixel in 8 directions with walking frames, and close up with the sprites in `src/art/`. `sky.ts` is the one place that decides how light it is at each time of day; `farm.ts` draws the desk scene.
- `src/ui/`: everything drawn with HTML: the start screen (`title.ts`), the Notebook, Help, teacher settings, the toolbar, the clock panel (`hud.ts`), the Try it tools, the ant and room card (`card.ts`), the messages (`toasts.ts`), the placing of panels on any screen size (`layout.ts`), kid-facing text and the styles. [DESIGN.md](DESIGN.md) describes the look and its rules.
- `src/app/`: story mode, narration, challenges, rewind, teacher settings and saving. `src/main.ts` ties it all together.
- `desktop/`: a small Electron wrapper that opens the same `index.html` full screen.

Run the tests with `npm test`. `scripts/longrun.ts` runs a colony for years without graphics to check growth and speed, and `scripts/balance.ts` counts how many days each species goes hungry.

Narration: lines live in `src/narration/lines.ts`. After changing them, run `npm run narration` with Python, `pip install kokoro-onnx soundfile`, ffmpeg, and the Kokoro model files (`kokoro-v1.0.onnx`, `voices-v1.0.bin` from the kokoro-onnx GitHub release `model-files-v1.0`) in `$KOKORO_DIR`. Only new or changed lines are recorded. A test fails if a line has no recording.

There is no hard limit on colony size: once the first shaft reaches its depth, the colony keeps adding new spiral shafts side by side for every extra 1,500 workers. Speed depends on the computer; with thousands of ants, 40× may run slower, and the panel says so.
