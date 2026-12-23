# Making a release

A release builds every file a school needs and attaches it to a GitHub release. Nobody has to install Node or run a build.

## Steps

1. Make sure `main` is green (the **CI** workflow passes) and the version you want is merged.
2. Bump the version in `package.json` (`npm version --no-git-tag-version 0.9.1`), commit, and merge. The start screen shows it. A release always shows the version of its tag.
3. Tag and push:

   ```sh
   git checkout main && git pull
   git tag v0.9.0          # use v0.9.0-rc.1 for a pre-release
   git push origin v0.9.0
   ```

4. The **Release** workflow (`.github/workflows/release.yml`) runs. It takes about 15 to 25 minutes:
   - **Web file and teacher kit** (Linux): tests, type check and build, then creates a *draft* release and attaches `ant-colony-<version>.html` and `teacher-kit-<version>.zip`.
   - **Desktop app** (Windows, macOS, Linux in parallel): builds the installers and attaches them.
   - **Checksums and publish**: writes `SHA256SUMS.txt` and publishes the release. If any job fails, the release stays a draft and nothing is published.
5. Run the [smoke test](smoke-test.md) on the published files before sending them to schools.
6. Fill in the release notes (the template in `release-notes-template.md` is used automatically).

A tag containing a dash (`v0.9.0-rc.1`) is published as a pre-release.

**If macOS runners are busy.** GitHub's Mac build machines are often oversubscribed, and a Mac job that waits too long is cancelled. The release is still published without the Mac installers, with a note in the release text, as long as the HTML file, teacher kit, Windows installer and Linux AppImage are there. To add the Mac installers later, open the run and choose **Re-run failed jobs**, or go to **Actions → Release → Run workflow** and type the tag. Either way the checksums are rewritten.

Pull requests that change the release workflow, the desktop wrapper or the kit run the same workflow as a **dry run**: everything is built and packaged on all three systems, but no release is created.

## What gets attached

| File | What it is |
| --- | --- |
| `ant-colony-<version>.html` | The whole app in one file. Opens in any modern browser, offline. |
| `teacher-kit-<version>.zip` | The teacher pages of the website to use without internet: **Start here.html**, `teacher/` (lessons, setup, printables), `study/` (pilot plan, feedback forms) and a copy of `ant-colony.html`. |
| `Ant-Colony-Setup-<version>.exe` | Windows installer (per user, no admin rights needed). |
| `Ant-Colony-<version>.exe` | Windows portable app (runs without installing). |
| `Ant-Colony-<version>.dmg`, `-arm64.dmg`, `-mac.zip` | macOS for Intel and Apple-silicon Macs. |
| `Ant-Colony-<version>.AppImage` | Linux. |
| `SHA256SUMS.txt` | Checksums for IT staff. |

The installers are **not code-signed**. Windows SmartScreen will warn ("More info", then "Run anyway"), and a Mac needs **System Settings → Privacy & Security → Open Anyway** the first time (macOS 14 and older: right-click, **Open**). Managed school computers may need IT to allow them. The HTML file has no such problem, which is why it is the first choice for classrooms.

## Why releases and not workflow artifacts

The account's GitHub Actions artifact storage is full, so `upload-artifact` fails. Release files do not count against that quota. The **CI** workflow still builds on pull requests but skips the artifact upload there. Pull requests that change the desktop app get a dry run of the **Release** workflow.

## Getting the files to schools

Teachers can open the [release page](https://github.com/SpaceGhostWannaBe/ant-colony-sim/releases) or, more simply, the [teacher website](https://spaceghostwannabe.github.io/ant-colony-sim/), which always has the newest web version and teacher kit. Where a school blocks both, download the files and share them through the school's channel (Google Drive or Classroom, email, or a USB stick):

```sh
gh release download v0.9.0 --repo SpaceGhostWannaBe/ant-colony-sim --dir ant-colony-v0.9.0
```

## During the study

The study runs on one frozen version (`v1.0.0`). Only blocker fixes ship, as `v1.0.x` patch releases, and every patch must still load colonies saved by earlier `v1.0` builds. Check the save-compatibility line in the smoke test before tagging a patch.
