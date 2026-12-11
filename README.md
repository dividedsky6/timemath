# Air Traffic

Phone app for CW handoff timings and commercial time math. It's an installable web app (PWA): no App Store, works offline, and saves your data on your phone.

## Put it on GitHub Pages (about 5 minutes)

1. On github.com, click **New repository**. Name it `timemath`, set it to **Public**, and create it.
2. Click **uploading an existing file** and drag in everything from this folder, including the `icons` folder. Commit.
3. Go to **Settings → Pages**. Under *Branch*, pick `main` and `/ (root)`, then **Save**.
4. After a minute or so your app is live at `https://dividedsky6.github.io/timemath/`.

## Install on your phone

- **iPhone (Safari):** open the link, tap **Share → Add to Home Screen**.
- **Android (Chrome):** open the link, tap **⋮ → Install app** (or *Add to Home screen*).

It opens full screen like a normal app and keeps working without signal.

**Offline:** after you open it once from the home screen with a connection, it is saved on the phone. It then opens instantly from the saved copy, even with no signal or one weak bar, and an orange OFFLINE tag shows in the header. The Breaks tab confirms it under *Offline*. Updates download quietly in the background and appear the next time you open it.

## Weekly schedule

`schedule.json` holds the full CW master schedule (Eastern times). The Rundown and Schedule tabs show one week at a time, Monday 12:00 PM ET to the next Monday 12:00 PM ET, and roll over on their own. Use ‹ › to peek at other weeks.

Your slides, edits and added games stay on your phone and sit on top of the master. *Undo my edits this week* on the Schedule tab puts a week back to the master. Games marked (Streaming) in the master are listed separately and kept out of the CW handoffs.

To change the master for everyone, edit `schedule.json` on GitHub (or ask Claude to rebuild it from a new PDF).

## Updating

Edit or re-upload files on GitHub. The app picks up the new version the next time you open it with a connection.

## Files

| File | What it does |
|---|---|
| `index.html` | Layout and styling |
| `core.js` | All the time math (handoff tiers, parsing, time zones) |
| `app.js` | Screens: Rundown, Time Math, Schedule, Breaks |
| `sw.js` | Offline support |
| `manifest.webmanifest`, `icons/` | Home-screen install |

## The math

- **S** = next game's on-air time, **T** = ending game's terminal break
- **Tip** = S + tip-after (default 6:00)
- **1 On time:** ending game off CW by S − T → CW has the next game at S
- **2 Late start on CW:** the game does not open on the app. It starts late on the CW (app comes up with it) the moment the terminal ends. Crew goes HARD into the pretip break at tip − min-before-tip − break length (default S + 2:00). To air at least the min late-start segment (default :30), it must start by S + 1:30, so the ending game is off CW by S + 1:30 − T
- **3 Runs long:** CW joins out of pretip break at S + pretip segment + break (default S + 4:30); ending game off CW by that − T
- **4 Very long:** off after tier 3 → CW joins at the first in-game break

All break lengths are editable on the **Breaks** tab.
