[English](taskbar-courses.md) · [Français](../fr/taskbar-courses.md)

# Taskbar & timetable

## "Barre des tâches" (taskbar) widget

Shows your **next Notion task** right on the Windows taskbar, on the left (where the weather button sits). When a course starts within the hour (or is under way), the second line shows that course: time, name, room.

- **Enable**: Catalog → *Barre des tâches*.
- **Hover**: lists the next 10 tasks with their due date.
- **Click**: opens the **Calendar** (enabling it if needed).
- **Right-click**: opens a flyout with today's courses (or the next day that has some) and open tasks grouped by due date (*Overdue*, *Today*, *Tomorrow*, *This week*…). Clicking a task opens the same detail panel as the Calendar. `Esc` or clicking elsewhere closes it.
- **Windows weather**: to free the slot, turn it off in *Windows Settings → Personalization → Taskbar → Widgets*.
- The strip hides while a fullscreen app (game, video, slideshow) is in front, like the taskbar.

Why not the Windows 11 Widgets board: it only hosts MSIX-packaged providers, and Lattice ships as an NSIS app. So Lattice draws a small transparent, non-activating window docked on the taskbar (see D29).

## Timetable (iCal / ADE)

1. ADE → *Export agenda* → copy the iCal **link** (INSA: `https://ade-outils.insa-lyon.fr/ADE-Cal:…`). Any `.ics` feed works.
2. Systray → **Paramètres…** → *Emploi du temps* → paste → **Importer**.

Courses appear in the **Calendar** (*Cours* button to hide them) and in the **taskbar** widget.

- **Week view**: courses sit on an hour timeline at their real time (like ADE), the day's tasks below; free slots stay empty and a red line marks the current time. Month view: compact chips.
- **Edit a course**: click it → title, times, type (e.g. turn a "projet" session into an *exam*), room, **linked task** (shown as "↳ task" in the slot, click to open). *Masquer* hides a course, *Rétablir ADE* drops your edits. Edited slots show ✎. A task linked to a slot no longer shows below (it lives in the slot).
- **Add a slot**: drag over free space on the timeline (e.g. Thursday 14h → 15h), or click for a 1 h slot → title, type, room, linked task.
- Edits and added slots stay local (`%APPDATA%\lattice-desk\courses\user.json`), unless the sync below is on, and survive ADE refreshes; nothing is sent back to ADE.
- **Automatic cleanup**: courses, added slots and edits that ended more than 2 weeks ago are deleted (and their row goes to the Notion trash when sync is on).
- Colour by session type: CM, TD, TP, exam, project. Hover a course for teachers, room and notes.
- ADE placeholder slots ("Créneau EPS / LV") hidden behind a real course are dropped.
- Refreshed every 4 h (↻ or *Actualiser* to force). The last import is cached under `%APPDATA%\lattice-desk\courses\`, so it works offline.
- The link embeds a personal token: it is stored in `config.json` (`courses.icalUrl`) and never shown back in the UI.

## Sync slots between PCs (Notion)

1. In Notion, create an **empty database** (full page), then `•••` → *Connections* → add the integration Lattice uses.
2. On the first PC: **Paramètres…** → *Synchro des créneaux* → paste the database link → **Synchroniser**. Lattice adds the columns it needs and uploads the slots.
3. On the other PC: same Lattice version, same Notion integration, same link.

- Synced: added slots and edits on ADE courses (title, times, type, room, note, linked task, done, hidden). The ADE link is set on each PC.
- Sent a few seconds after a change; received every 2 minutes, on start and on resume. Offline changes go out with the next sync.
- Same slot changed on both sides: the latest change wins (keep both clocks right).
- You can also edit, delete or **add a row** in Notion (title + *Horaire* with a time). Leave the *Lattice* column alone, and create a new row rather than duplicating one.

## Dev

`LATTICE_TASKBAR_IGNORE_FULLSCREEN=1` disables fullscreen hiding (useful when a screen-capture or remote-control tool puts a fullscreen overlay on top).
