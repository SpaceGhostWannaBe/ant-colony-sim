# Ant Colony design language

> A pixel-art ant colony for elementary school classrooms: children aged 5 to 11 at shared computers, and the teacher who has 25 of them to get started.

This file describes the interface: everything drawn with HTML in the simulation, and the teacher website. The art inside the world (ants, soil, desk scene) has its own guide in [docs/art-style.md](docs/art-style.md). The tokens live in `src/ui/styles.css`; `docs/site/doc.css` repeats the ones the website uses.

## 1. Visual theme

**Theme statement:** warm, hand-made, a field notebook lying on a wooden desk.

**Character:** Things to read are on cream paper. Things that run the colony are on riveted wood. Edges are hard, corners are square and shadows are solid blocks, so the interface looks cut from the same pixels as the ants. The nest is the show: panels stay at the edges and never cover each other.

**References:** SimAnt and other 1990s simulation games (framed panels, picture buttons), PhET classroom simulations (few controls in small groups, help only when asked for), Minecraft's world creation screen (each choice says what it does), paper field journals.

## 2. Color palette

### Paper and ink
| Token | Value | Use |
| --- | --- | --- |
| `--ink` | `#2b1a10` | Text; the darkest outline |
| `--ink-soft` | `#6b4a33` | Second-level text (7.4:1 on paper) |
| `--paper` | `#fff6e3` | Panels, dialogs, website background |
| `--paper-2` | `#f3e2bf` | Buttons, footers, table heads |
| `--paper-hi` | `#ffe9b8` | Button under the mouse |
| `--card` | `#fffbef` | A choice not picked yet; chart paper |
| `--line` | `#d6bf95` | Quiet dividers only, never the edge of a control |
| `--box` | `#9c7c4c` | Edge of a choice that is not picked (3.8:1) |
| `--edge` | `#5a3a22` | Border of every panel and button |

### Wood
| Token | Value | Use |
| --- | --- | --- |
| `--wood`, `--wood-dark` | `#6a4028`, `#4a3020` | Clock panel, Try it panel, "where to look" buttons |
| `--cream`, `--cream-soft` | `#fff3d6`, `#e9d2a6` | Text on wood (8.0:1 and 6.0:1) |
| `--gold-text` | `#ffe08a` | Numbers on wood (6.9:1) |
| `--note` | `#ffd0a0` | "Paused", "as fast as this computer can" |

### Meaning
| Token | Value | It means | Never use it for |
| --- | --- | --- | --- |
| `--go` (`--go-hi` under the mouse) | `#3f7424` (`#468028`) | The way on. **One per screen.** | A second action, decoration |
| `--picked` | `#f2b134` | Chosen or switched on | "Important" |
| `--leave` (`--leave-hi`) | `#ffd9c9` (`#ffc4ad`) | Exit, and messages about a problem | Delete buttons (those ask first) |
| `--story` | `#e3eeff` | The narrator and the story | Anything the colony says |
| `--good` | `#fff2c4` | Milestones; looking back at a past day | |
| `--alert` | `#8a2b12` | Warnings a child must read (ants that sting) | |
| `--logo` | `#d9542b` | The name on the start screen | |
| `--focus` | `#1f5fbf` | Keyboard focus ring, 3 px (white on wood) | |

There is one look, no dark mode. The world behind the panels goes from day to night on its own.

## 3. Typography

| Family | Stack | For |
| --- | --- | --- |
| `--pixel` | `AntDigits, 'Pixelify Sans', monospace` | Titles, buttons, names of things. **18 px and up only.** |
| `--text` | `'Atkinson Hyperlegible', 'Segoe UI', Verdana, sans-serif` | Everything a child reads, every number |

`AntDigits` is Atkinson for just the digits and the capital C. In the pixel font 5 looks like S, 2 like Z, 0 like O and C like O. It comes first in every pixel stack, in HTML and on the canvas (`PIXEL_STACK` in `src/ui/fonts.ts`). Ligatures are off everywhere, because the pixel "fi" turns "file" into "Ale".

| Token | Size | Use |
| --- | --- | --- |
| `--fine` | 15 px | Second lines, tips, version number. Nothing smaller. |
| `--body` | 16 px | Reading text, numbers |
| `--label` | 18 px | Buttons, fact pages, challenges |
| `--lead` | 20 px | Panel titles, the narrator, K-2 buttons |
| `--h3` | 22 px | Steps, card titles |
| `--h2` | 28 px | Dialog titles, the big start buttons |
| | 64 px | The name on the start screen, nowhere else |

Line height is 1.4 for text, 1.5 in dialogs and 1.15 for headings.

## 4. Components

| Component | Where | Purpose and variants |
| --- | --- | --- |
| Button | `button` | 3 px edge, bevel, at least 40 px high. `.go` the way on, `.on` switched on, `.exit` leave, `.x` close, `.fold` arrow that folds a panel |
| Paper panel | `.panel` | Things to read: dialogs, cards, messages |
| Wood panel | `.wood` | Things that run the colony: clock panel, Try it |
| Choice card | `.pick` in `.picks` | A real radio button drawn as a card with a tick box. Always one row per question |
| Step | `.step` | A numbered question with its choices |
| Dialog | `dialog()` in `dialog.ts` | Title, Close, a body that scrolls. `tabs` adds a tab row, `tall` keeps one height for every tab |
| Question | `ask()` in `dialog.ts` | Two buttons that say what happens ("Delete it", "Keep it"). The safe one is green and has the focus |
| Problem line | `dialogNote()` | A problem, written inside the dialog where it happened |
| Message | `.toast` | Something happened in the colony. `.milestone`, `.warn` |
| Narrator | `#narrator` | Every spoken line, always written out, with a button to hear it again |
| Caption | `.said` in `title.ts` | What the narrator says on the start screen, written under the choices |
| Icon | `icon()` in `icons.ts` | Pixel icons drawn in code. No emoji: they look different on every computer |

### Screens

| Screen | File | The one green button |
| --- | --- | --- |
| Home | `title.ts` | **Continue my colony**, or **Start a new colony** when there is none |
| Start a new colony | `title.ts` | **Start**, after 1 Pick your ants, 2 Pick their home, 3 Pick how to begin |
| The colony | `toolbar.ts`, `hud.ts`, `tools.ts`, `card.ts`, `toasts.ts` | None: the colony is already running |
| Notebook | `notebook.ts` | None: Ant facts, Chart, Diary, Challenges, for reading |
| Saved colonies | `title.ts` | **Continue** |
| For teachers, Help | `teacher.ts`, `help.ts` | None: settings save as they change |

### Where a new control goes

| It… | Goes in |
| --- | --- |
| changes time | the clock panel, top right |
| changes the colony | Try it, left |
| moves the view | "where to look", bottom right |
| is something to read | a tab in the Notebook |
| is about this computer or a class | For teachers |
| opens, saves or moves a colony | Saved colonies |

The toolbar is for doors to other places and things that can be switched on (room names, scent trails, sound). It is full.

## 5. Layout

- **Base unit** 4 px. Gaps are 4, 6 or 8 inside a group, 12 or 16 between groups, 24 for dialog padding.
- **Edges:** panels sit 14 px from the window edge (10 px on small screens). The left 66 px belong to the depth ruler.
- **Widths:** clock panel 360 px, Try it 260 px, ant card 380 px, dialogs up to 900 px, questions 540 px, start screen 660 px, new colony page 980 px.
- `src/ui/layout.ts` places the colony's panels in a fixed order, each one avoiding the ones before it. New floating panels must be added there, not positioned by hand.

## 6. Depth

| Level | How it looks | For |
| --- | --- | --- |
| Pressed in | Inset shadow, moved down 1 px | A button while it is held down |
| Raised | Inset 3 px bevel, light top left | Buttons |
| Floating | Solid shadow 4 px right and down, no blur | Paper and wood panels |

Order from back to front: the world, the colony's panels, More menu (5), start screen (10), dialogs (20). Messages from the colony stay below dialogs.

## 7. Do's and don'ts

### Do
- Give every screen with a next step one green button, and keep it on screen without scrolling at 1366x768.
- Say what a button does in a child's words, in one to three words: "Drop food", "Whole nest".
- Tell children what a choice gives them, in one short line under it.
- Show "chosen" with gold **and** a tick or a pressed state. Color alone is not enough.
- Write every spoken line on the screen as well.
- Keep Exit and Menu in sight at all times.

### Don't
- Don't hide a control for lack of room. Fold a panel, or move it into More; `layout.ts` does this.
- Don't use the pixel font below 18 px, or for sentences.
- Don't add rounded corners, blur, gradients or see-through glass. The round discs behind the numbers' icons are part of the art.
- Don't use emoji or browser pop-ups (`alert`, `confirm`): some school setups block them.
- Don't start with the sound on.
- Don't name the end of an ant or a colony in a cheerful or scary way. Say it plainly.

## 8. Responsive

The simulation is made for computers with a mouse or trackpad. Phones get a note that says so.

| Window | What changes |
| --- | --- |
| Up to 1400 px wide or 800 px high (classroom laptops, 1366x768) | Smaller clock panel; toolbar buttons that do not fit move into **More**, least important first |
| Not enough height | The clock panel drops its chart line, then its numbers; Try it folds; the ant card scrolls inside itself |
| 2200x1200 and up | Everything drawn 1.35 times bigger (`--big`) |
| 3400x1800 and up | Everything drawn 2 times bigger |
| K-2 screen (a teacher setting) | Bigger words, 48 px buttons, no chart line, rewind, weather, trails or diary, two ways to begin instead of three |

The website uses rem with a root size that grows with the window (18 to 32 px). Below 860 px it is one column, and wide tables scroll inside their own box.

## 9. Agent prompt guide

**When you change the interface:**
- Use the tokens above. A new color needs a meaning that is not in the table yet, a row in this file, and 4.5:1 for text or 3:1 for the edge of a control.
- Look for the component in section 4 before writing a new one, and use the table "Where a new control goes" before adding to the toolbar.
- Check the result in a real window at 1366x768, 1024x600 and 2560x1440, and once with the keyboard only.
- A new spoken line needs a recording (`npm run narration`), or a test fails.
- If the wording of a button changes, change it in Help, `docs/teacher/` and `docs/deploy/smoke-test.md` too.

**Never change without asking:**
- One green button per screen.
- Exit stays on the toolbar, and no control is ever off screen or covered.
- The app starts muted.
- Starting a new colony never deletes the old one.

**Known gaps:**
- Only the harvester ant, brood, food and depth have painted icons in the clock panel; the others are drawn in code.
- Printed pages in `docs/teacher/printables` and `docs/study/forms` are plain black on white on purpose, and each carries its own styles so that a single file can be passed on. The Notebook's chart prints with a heading (`.printonly`) that names the colony.

## 10. Motion

- New messages pop in three hard steps over 0.25 s. The camera glides to what it follows. Nothing else in the interface moves.
- With "reduce motion" on the computer, both stop, and the light in the world stays steady.

## 11. Voice

- Short sentences, present tense, words a second grader can read. Ants are "she", and workers are "sisters".
- Say **colony**, **nest**, **room**, **ant farm**, **start screen**. Avoid species picker, habitat, mode, session, load, export.
- Problems say what to do next: "That file is not an Ant Colony file. Colony files end in .json."
- Facts that are estimates say so (Notebook, "Measured or estimated?").
- American spelling in everything people read.
