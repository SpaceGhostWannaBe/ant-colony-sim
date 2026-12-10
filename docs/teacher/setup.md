# Setting up Ant Colony in a classroom

You need one file, or one app, per computer. No internet connection is needed once the file is on the computer.

**Easiest: the web version.** Open the Ant Colony teacher website (the address your project lead shared) in Chrome, Edge, Firefox or Safari and choose **Open the simulation**. Nothing to install, and it always has the latest version. Share that address with students, or make a class link from it (see below). The downloads below are for computers without a reliable internet connection.

## Which download

| Classroom computers | Use | How |
| --- | --- | --- |
| Chromebooks | `ant-colony-<version>.html` | Copy it to each Chromebook (Google Drive, a USB stick, or download). Open the **Files** app, find the file, double-click it. It opens in Chrome. |
| Windows or Mac laptops | `ant-colony-<version>.html` | Double-click the file. It opens in your web browser. |
| Windows lab, full screen without a browser | `Ant-Colony-Setup-<version>.exe` | Run it once per computer (no admin rights needed). Windows may warn that the app is unrecognized: choose **More info**, then **Run anyway**, or ask IT to allow it. |
| Mac lab, full screen without a browser | `Ant-Colony-<version>.dmg` | Drag the app to Applications. The first time, right-click it and choose **Open**. |

Your project lead will give you these files. They are the same for every class.

**Tip:** on a Chromebook you can also put the file in Google Drive, make it available offline, and open it from there.

## Full screen

The app goes full screen when a colony starts. The **⛶** button (top bar) switches full screen on and off. In a browser, <kbd>Esc</kbd> also leaves full screen.

## Saving and continuing

- The colony saves itself every few in-game days and when the window closes. Next lesson, choose **Continue my colony** on the title screen.
- The save is stored **in that browser on that computer** for that signed-in user. Another computer, another browser, or another student account will not see it.
- **Starting something new never deletes a colony.** The old one moves to **Saved colonies** on the start screen, which keeps up to 24 colonies per computer. Two classes sharing computers can each pick their own colony there.
- **Save my colony to a file** (start screen) saves a `.json` file (named like `ant-colony-florida-harvester-ant-day-42.json`) that students can keep in Google Drive or on a USB stick. **Open a colony file** loads it on any computer.
- **Guest mode and some managed Chromebooks wipe saved data at sign-out.** Test this once before you rely on it (sign out, sign back in, open the file). If saves are wiped, have students save to a file at the end of each lesson.
- Rewind history (the slider) lasts only until the window is closed.

## Classroom settings and class links

On the start screen, **For teachers** has checkboxes for the classroom settings. They are saved on that computer, and the panel also builds a **class link** that carries the same settings to every computer.

A class link is the app's file or web address followed by `?` and settings joined with `&`, for example:

```
ant-colony.html?start=story&mode=k2&maxspeed=5
```

| Setting | Values | What it does |
| --- | --- | --- |
| `start` | `story`, `new`, `big` | Skips the start screen. `story` is the narrated **Watch a colony grow**; `new` is a new queen with no story; `big` is **Visit a big colony**. |
| `species` | `harvester`, `winter`, `fire`, `leafcutter` | Which ant. |
| `habitat` | `wild`, `farm` | Outdoors or the ant farm. |
| `mode` | `k2` | The simpler K-2 screen. |
| `rewind` | `off` | Hides rewind and the day slider. |
| `tools` | `off` | Hides Drop food, Weather and Lead an ant. |
| `narration` | `off` | Starts with the voice muted (captions still show). |
| `maxspeed` | `1`, `2`, `5`, `15`, `40` | The fastest speed students can choose. |
| `stopday` | a day number | Pauses the colony on that day and tells the class, so everyone stops at the same point. |

Settings in a link win over the saved settings and are not saved. Put the link in Google Classroom, or make a desktop shortcut to it. On a Chromebook, opening a local file with settings may need the file's full path; making the link from **For teachers** on that Chromebook avoids typing it.

## Sound

Narration plays out loud and always shows captions. The app launches muted; the **Mute** button in the top bar turns the sound on and off. In a full room, keep student computers muted (or use headphones) and play **Watch a colony grow** on the projector for the whole class.

## Projector

For whole-class viewing, use **Visit a big colony**, press <kbd>L</kbd> for room names and zoom in with <kbd>+</kbd>. Numbers in the upper-right panel are small from the back of the room; read them aloud or zoom the browser (<kbd>Ctrl</kbd> and <kbd>+</kbd>).

## Common problems

| Problem | Fix |
| --- | --- |
| The file opens as text or downloads again | Right-click it, choose **Open with**, then Chrome (or another browser). |
| A Chromebook will not open the file | District policy may block local files. Ask IT, or ask your project lead for a web link. |
| **Continue my colony** is missing | Look in **Saved colonies**. If it is not there, the colony was saved in a different browser, user account or computer, or the device wipes data at sign-out; use **Open a colony file** if the student saved one. |
| Everything is very slow at 40x | Big colonies are heavy. Use 5x or 15x, or a new colony instead of a big one. |
| A student lost the queen | Press <kbd>Q</kbd> or click **Find queen**. |
| A student is lost in the soil | Press <kbd>0</kbd> to see the whole nest, or <kbd>H</kbd> for the entrance. |
| Windows says the app is unrecognized | It is not code-signed. **More info**, then **Run anyway**, or use the HTML file instead. |

## Keyboard shortcuts

<kbd>Space</kbd> pause · <kbd>F</kbd> faster · <kbd>G</kbd> slower · <kbd>R</kbd> rewind a day · <kbd>+</kbd> / <kbd>-</kbd> zoom · <kbd>0</kbd> whole nest · <kbd>Q</kbd> find the queen · <kbd>H</kbd> entrance · <kbd>L</kbd> room names · <kbd>T</kbd> scent trails · arrows or WASD to move.
