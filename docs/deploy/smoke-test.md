# Smoke test before sending a release to schools

Run this on the **published release files**, not a local build. It takes about 30 minutes per computer. Record the result in the release notes or a GitHub issue.

Test on at least:

- [ ] A **managed school Chromebook**, signed in as a student account under the district's real policy (this is the most important one)
- [ ] A **Windows** computer (school image if possible)
- [ ] A **Mac**
- [ ] A **1366x768** screen (most school Chromebooks) and a projector or large display

## 1. Getting it open

- [ ] `ant-colony-<version>.html` downloads and opens by double-click (Chromebook: from the Files app) with no internet connection (turn Wi-Fi off after downloading).
- [ ] The start screen shows one green button. **Start a new colony** leads to the three choices and a green **Start** button, all on screen without scrolling at 1366x768.
- [ ] The start screen (bottom) and **For teachers** show the expected version number.
- [ ] Windows: the installer and the portable `.exe` both start. Note what SmartScreen shows.
- [ ] Mac: the app opens after **System Settings → Privacy & Security → Open Anyway** (macOS 14 and older: right-click, **Open**). Note any Gatekeeper message.
- [ ] `SHA256SUMS.txt` matches (`sha256sum -c SHA256SUMS.txt`, or `Get-FileHash` on Windows).

## 2. A lesson's worth of use

- [ ] **Visit a big colony** (harvester): ants move, the panel shows numbers that are easy to read, room names show, and <kbd>L</kbd> hides them.
- [ ] **Start a new colony → Ant farm → Visit a big colony → Start** opens the farm on the desk.
- [ ] Click an ant: her card appears and the view follows her.
- [ ] **Watch a colony grow**: the story plays with narration and captions and reaches the first spring. Note how long it takes on this computer (about 7.5 minutes on a fast one).
- [ ] **New queen, no story**: fast forward reaches the first workers within a lesson.
- [ ] **Try it**: drop food, switch weather to Rain and back to Natural; lead an ant by pressing and holding on her.
- [ ] **Notebook** (Ant facts, Chart, Diary, Challenges) and **Help** open and close; nothing opens a web page unexpectedly.
- [ ] Run at 40x for 5 minutes with a big colony: the date keeps moving at roughly 30 days a minute, the ants still animate smoothly, and fan noise and battery drain are acceptable.
- [ ] The app launches muted (**Mute: ON**); clicking it turns narration on (captions always show), and clicking again mutes it.

## 3. Saving between lessons

- [ ] Run a new colony to at least day 30, close the tab or app, reopen: **Continue my colony** returns to the same day. Close it once with **Exit** and once with the window's own close button.
- [ ] Chromebook: sign out, sign back in as the same student, reopen: the colony is still there. **If it is gone, the district wipes browser storage.** Teachers must use **Saved colonies → Save to a file** at the end of each lesson; tell them.
- [ ] Starting a new colony keeps the old one in **Saved colonies**.
- [ ] **Saved colonies → Save to a file** makes a `.json` file (named like `ant-colony-florida-harvester-ant-day-42.json`), and **Open a colony file** loads it on a second computer.
- [ ] A colony saved by the previous release still loads (saves are migrated).
- [ ] Patch releases only: a colony saved by the previous `v1.0.x` loads in this version.

## 4. Classroom conditions

- [ ] Sound is off by default, or teachers know how to mute it (25 computers in one room).
- [ ] Text and numbers can be read from the back of the room on the projector.
- [ ] **For teachers**: speed cap, rewind off, tools off, sound on and K-2 mode work and stay set after a reload.
- [ ] A class link (`?start=story&mode=k2&maxspeed=5&stopday=30`) opens straight into the story with those settings and pauses on day 30. On a Chromebook, test the link from Google Classroom or a shortcut.

## Result

| Computer | Version | Pass or fail | Notes |
| --- | --- | --- | --- |
| | | | |

A fail in section 1 or 3 on the Chromebook blocks the release for Chromebook classes.
