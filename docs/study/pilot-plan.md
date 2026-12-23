# Pilot plan

The pilot runs the four lessons in **one K-2 class and one grades 3-5 class** over about two weeks, before the study starts. Its job is to find what breaks or confuses with real children while changes are still cheap.

The full deployment plan (phases, fix order, distribution) is a separate document kept by the project lead.

## Before the pilot

- [ ] Release candidate tagged (`v0.9.x`) and the [smoke test](https://github.com/SpaceGhostWannaBe/ant-colony-sim/blob/main/docs/deploy/smoke-test.md) passed on a **district Chromebook** and on the pilot classroom's own computers.
- [ ] Teacher dry run done: each pilot teacher has installed the app and walked through all four lessons on their own (about 2 hours total).
- [ ] Saved colonies survive sign-out on the pilot computers (smoke test section 3), or the class uses **Saved colonies → Save to a file** at the end of each lesson.
- [ ] Journal pages and forms printed (see below).
- [ ] Class links made in **For teachers** for each lesson (recommended: `maxspeed=5` for observation lessons, `stopday` for the growth log) and posted where students can open them.
- [ ] An observer booked for at least Lessons 1 and 3 in each class.
- [ ] School approvals in place (district research approval and parent notice or consent, as the school requires). The app collects no data; all feedback is on paper and anonymous.

## Schedule

| Week | K-2 class | Grades 3-5 class |
| --- | --- | --- |
| 1 | Lesson 1, Lesson 2 | Lesson 1, Lesson 2 |
| 2 | Lesson 3, Lesson 4 | Lesson 3, Lesson 4 |
| End of week 2 | Teacher end-of-pilot form; 20-minute debrief call | Same |

## Pass criteria

The pilot passes when all five are met. They are starting proposals; the project lead and teachers can adjust them before the pilot begins.

| Measure | Pass level | Evidence |
| --- | --- | --- |
| Setup time | Class running within 10 minutes of the lesson start | Teacher lesson log |
| Task completion | At least 80% of students finish their track's journal tasks | Journal pages (teacher's count) |
| Lost work | No class loses a saved colony | Teacher lesson log, observer sheet |
| Wellbeing | No student upset by content beyond a brief question | Observer sheet, teacher log |
| Teacher verdict | "I would use this again" rated 4 or 5 out of 5 | Teacher end-of-pilot form |

## Feedback forms

All printable from `forms/`. None asks for student names.

| Form | Who fills it in | When |
| --- | --- | --- |
| [student-exit-tickets.html](forms/student-exit-tickets.html) | Each student (K-2: circle a face; 3-5: three questions) | Last 3 minutes of every lesson |
| [teacher-lesson-log.html](forms/teacher-lesson-log.html) | Teacher | Right after each lesson (5 minutes) |
| [observer-sheet.html](forms/observer-sheet.html) | Observer | During observed lessons |
| [teacher-end-of-pilot.html](forms/teacher-end-of-pilot.html) | Teacher | After Lesson 4 |

## Feedback loop

Weekly during the pilot, and as needed during the study:

1. **Collect.** Teachers send the lesson logs (a phone photo is fine) and any urgent problem to the project lead. Exit tickets are tallied by the teacher or observer.
2. **File.** Each problem becomes a GitHub issue using the **Classroom feedback** or **Bug report** template. Include the app version, the computer type, what the class was doing and what happened. **Never put student names, photos of students, or identifying details in an issue.** Screenshots of the app are fine.
3. **Triage** every issue with one label:
   - `blocker`: stops a lesson or loses work. Fix in a patch release this week.
   - `before-v1`: fix before the study starts.
   - `later`: after the study.
4. **Fix and release.** App fixes go into the app; kit changes go into `docs/teacher/`. A new `v0.9.x` is tagged, the smoke test is re-run, and the files are re-shared.
5. **Close the loop.** Tell the teacher what changed in the release notes, in plain words.

## After the pilot

- All `before-v1` issues fixed; the kit updated with what teachers learned (timings, wording, common student questions).
- Tag `v1.0.0`, run the full smoke test, and freeze it for the study.
- During the study only `blocker` issues are fixed, as `v1.0.x` patches that keep saved colonies loading.
