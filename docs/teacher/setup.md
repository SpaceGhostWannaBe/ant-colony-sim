# Setting up Ant Colony in a classroom

You need one file, or one app, per computer. No internet connection is needed once the file is on the computer.

**Easiest: the web version.** Open the Ant Colony teacher website (the address your project lead shared) in Chrome, Edge, Firefox or Safari and choose **Open the simulation**. Nothing to install, and it always has the latest version. Share that address with students, or make a class link from it (see below). The downloads below are for computers without a reliable internet connection.

## Starting a colony

The start screen has one green button. **Continue my colony** goes back to the last colony on that computer. On a computer with no colony yet, the green button is **Start a new colony**, which asks three things on one page:

1. **Pick your ants:** one of four real species.
2. **Pick their home:** **Outdoors** or **Ant farm**.
3. **Pick how to begin:** **Watch a colony grow** (a narrated story), **Visit a big colony**, or **New queen, no story**.

Then click the green **Start** button. The app remembers the last choices on that computer.

## Which download

| Classroom computers | Use | How |
| --- | --- | --- |
| Chromebooks | `ant-colony-<version>.html` | Copy it to each Chromebook (Google Drive, a USB stick, or download). Open the **Files** app, find the file, double-click it. It opens in Chrome. |
| Windows or Mac laptops | `ant-colony-<version>.html` | Double-click the file. It opens in your web browser. |
| Windows lab, full screen without a browser | `Ant-Colony-Setup-<version>.exe` | Run it once per computer (no admin rights needed). Windows may warn that the app is unrecognized: choose **More info**, then **Run anyway**, or ask IT to allow it. |
| Mac lab, full screen without a browser | `Ant-Colony-<version>.dmg` | Drag the app to Applications. The first time, macOS refuses to open it: go to **System Settings → Privacy & Security** and choose **Open Anyway**. (On macOS 14 and older, right-click the app and choose **Open**.) |

Your project lead will give you these files. They are the same for every class.

**Tip:** on a Chromebook you can also put the file in Google Drive, make it available offline, and open it from there.

## Full screen

The app goes full screen when a colony starts. The **Full screen** button (top bar) switches it on and off. On small screens it is under **More**. In a browser, <kbd>Esc</kbd> also leaves full screen.

## Saving and continuing

- The colony saves itself every 20 seconds and when the window closes. Next lesson, choose **Continue my colony** on the start screen.
- The save is stored **in that browser on that computer** for that signed-in user. Another computer, another browser, or another student account will not see it.
- **Starting something new never deletes a colony.** The old one moves to **Saved colonies** on the start screen, which keeps up to 24 colonies per computer. Two classes sharing computers can each pick their own colony there.
- In **Saved colonies**, **Save to a file** makes a `.json` file (named like `ant-colony-florida-harvester-ant-day-42.json`) that students can keep in Google Drive or on a USB stick. **Open a colony file**, in the same place, loads it on any computer.
- **Guest mode and some managed Chromebooks wipe saved data at sign-out.** Test this once before you rely on it (sign out, sign back in, open the file). If saves are wiped, have students save to a file at the end of each lesson.
- Every day watched in a lesson can be looked back at. Between lessons the app keeps up to 12 past days, spread from the first day to the newest.

## Classroom settings and class links

On the start screen, **For teachers** has the classroom settings. They are saved on that computer as soon as you change them. The same page makes a **class link** that opens every computer the same way: pick what it opens (the story, a big colony or a new queen, which ants, outdoors or ant farm) and click **Copy link**.

A class link is the app's file or web address followed by `?` and settings joined with `&`, for example:

```
ant-colony.html?start=big&mode=k2&maxspeed=5
```

Links made in **For teachers** name every setting, so they work the same on a computer where someone saved other settings.

| Setting | Values | What it does |
| --- | --- | --- |
| `start` | `story`, `new`, `big` | Skips the start screen. `story` is the narrated **Watch a colony grow**; `new` is **New queen, no story**; `big` is **Visit a big colony**. |
| `species` | `harvester`, `winter`, `fire`, `leafcutter` | Which ant. |
| `habitat` | `wild`, `farm` | Outdoors or the ant farm. |
| `mode` | `k2`, `full` | `k2` is the simpler K-2 screen: bigger text, no rewind, weather, scent trails, chart, diary or **New queen, no story**, and nothing faster than 5x. `full` is the screen with everything. |
| `rewind` | `off` | Hides rewind and the day slider. |
| `tools` | `off` | Hides Drop food, Weather and Lead an ant. |
| `sound` | `on` | Starts with the sound on. Without it the app starts muted (captions always show). |
| `maxspeed` | `1`, `2`, `5`, `15`, `40` | The fastest speed students can choose. The story also keeps to it, so leave this out for the story: at 5x it takes more than 40 minutes. |
| `stopday` | a day number | Pauses the colony on that day and tells the class, so everyone stops at the same point. `0` means never. |
| `outline` | `off` | Removes the light rim around the ants, which is there for projectors and color-blind students. |
| `calm` | `on` | Steady light with no day and night, for light-sensitive students. |

Settings in a link win over the saved settings and are not saved. Put the link in Google Classroom, or make a desktop shortcut to it. On a Chromebook, opening a local file with settings may need the file's full path; making the link from **For teachers** on that Chromebook avoids typing it.

## Sound

Narration plays out loud and always shows captions. The app launches muted; the **Mute** button in the top bar turns the sound on and off. In a full room, keep student computers muted (or use headphones) and play **Watch a colony grow** on the projector for the whole class.

## Projector

For whole-class viewing, use **Visit a big colony** and zoom in with <kbd>+</kbd>. Room names are on; <kbd>L</kbd> hides and shows them. On very large screens the buttons and panels are drawn bigger by themselves. If the numbers in the upper-right panel are still small from the back of the room, read them aloud or zoom the browser (<kbd>Ctrl</kbd> and <kbd>+</kbd>).

## Common problems

| Problem | Fix |
| --- | --- |
| The file opens as text or downloads again | Right-click it, choose **Open with**, then Chrome (or another browser). |
| A Chromebook will not open the file | District policy may block local files. Ask IT, or ask your project lead for a web link. |
| **Continue my colony** is missing | Look in **Saved colonies**. If it is not there, the colony was saved in a different browser, user account or computer, or the device wipes data at sign-out; use **Saved colonies → Open a colony file** if the student saved one. |
| Everything is very slow at 40x | Big colonies are heavy. Use 5x or 15x, or a new colony instead of a big one. |
| A student lost the queen | Click **Queen** (bottom right) or press <kbd>Q</kbd>. |
| A student is lost in the soil | Click **Whole nest** or **Entrance** (bottom right), or press <kbd>0</kbd> or <kbd>H</kbd>. |
| Windows says the app is unrecognized | It is not code-signed. **More info**, then **Run anyway**, or use the HTML file instead. |

## Keyboard shortcuts

<kbd>Space</kbd> pause · <kbd>F</kbd> faster · <kbd>G</kbd> slower · <kbd>R</kbd> rewind a day · <kbd>+</kbd> / <kbd>-</kbd> zoom · <kbd>0</kbd> whole nest · <kbd>Q</kbd> find the queen · <kbd>H</kbd> entrance · <kbd>L</kbd> room names · <kbd>T</kbd> scent trails · arrows or WASD to move.
