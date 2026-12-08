# Smoke test before sending a release to schools

Run this on the **published release files**, not a local build. It takes about 30 minutes per computer. Record the result in the release notes or a GitHub issue.

Test on at least:

- [ ] A **managed school Chromebook**, signed in as a student account under the district's real policy (this is the most important one)
- [ ] A **Windows** computer (school image if possible)
- [ ] A **Mac**
- [ ] A **1366x768** screen (most school Chromebooks) and a projector or large display

## 1. Getting it open

- [ ] `ant-colony-<version>.html` downloads and opens by double-click (Chromebook: from the Files app) with no internet connection (turn Wi-Fi off after downloading).
- [ ] The title screen shows the expected version number.
- [ ] Windows: the installer and the portable `.exe` both start. Note what SmartScreen shows.
- [ ] Mac: right-click, **Open** works on the first launch. Note any Gatekeeper message.
- [ ] `SHA256SUMS.txt` matches (`sha256sum -c SHA256SUMS.txt`, or `Get-FileHash` on Windows).

## 2. A lesson's worth of use

- [ ] **Visit a big colony** (harvester): ants move, the panel shows numbers that are easy to read, room names show with <kbd>L</kbd>.
- [ ] Click an ant: her card appears. **Follow** keeps her on screen.
- [ ] **Start with a new queen**: within the first 2 minutes something visibly happens (queen lands, wings off, digging), and fast forward reaches the first workers within a lesson.
- [ ] **Try it**: drop food, switch weather to Rain and back to Natural; lead an ant by pressing and holding on her.
- [ ] **Ant facts**, **Chart**, **Diary**, **Help** open and close; nothing opens a web page unexpectedly.
- [ ] Run at 40x for 5 minutes with a big colony: the date keeps moving at roughly 30 days a minute, the ants still animate smoothly, and fan noise and battery drain are acceptable.
- [ ] Narration (when available): plays, has captions, and can be muted.

## 3. Saving between lessons

- [ ] Run a new colony to at least day 30, close the tab or app, reopen: **Continue my colony** returns to the same day (or within one day).
- [ ] Chromebook: sign out, sign back in as the same student, reopen: the colony is still there. **If it is gone, the district wipes browser storage.** Use Save to file (when available) and tell teachers.
- [ ] Choosing **Start with a new queen** with a saved colony asks before replacing it.
- [ ] Patch releases only: a colony saved by the previous `v1.0.x` loads in this version.

## 4. Classroom conditions

- [ ] Sound is off by default, or teachers know how to mute it (25 computers in one room).
- [ ] Text and numbers can be read from the back of the room on the projector.
- [ ] Teacher settings (when available): speed cap, rewind off, tools off and narration off all work and stay set after a reload.

## Result

| Computer | Version | Pass or fail | Notes |
| --- | --- | --- | --- |
| | | | |

A fail in section 1 or 3 on the Chromebook blocks the release for Chromebook classes.
