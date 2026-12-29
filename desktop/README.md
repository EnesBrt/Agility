# Agility desktop

Agility is a local desktop workspace for solo development. A new installation starts empty. Projects, task order, sprint plans, checklists, notes and drafts live in SQLite on this device. The [design prototype](../prototype) has separate sample data.

## Install Agility

Use the installers on [GitHub Releases](https://github.com/EnesBrt/Agility/releases). For an existing workspace, [back up first](#upgrading-from-an-earlier-version). Check the version in **Settings** after installation.

Agility 1.0 targets current desktop releases and newer versions in these families. Earlier versions and other Linux distributions are outside this support policy. Future OS updates need fresh testing. See each release’s notes for the actual test environments.

| System | Download | Install |
| --- | --- | --- |
| [macOS 27](https://support.apple.com/en-us/127255) on Apple silicon | Universal `.dmg` | Open the image, drag **Agility** to Applications, eject the image and open the app from Applications. |
| [Windows 11 26H2](https://learn.microsoft.com/en-us/windows/release-health/windows11-release-information) x64 | `x64-setup.exe` | Run the installer, then launch Agility from Start. The [WebView2 runtime](https://v2.tauri.app/distribute/windows-installer/) may need an internet connection during setup. |
| [Ubuntu 26.10](https://ubuntu.com/about/release-cycle) Desktop amd64 | `amd64.deb` | Open a terminal in the download folder. Run `sudo apt install ./Agility_1.0.0_amd64.deb`, substituting the exact filename. Launch Agility from the app menu. |

### Verify the download

Download `SHA256SUMS` from the same release and compare the entry for your file with the output below. Substitute the actual filename. If the hash differs, stop and discard the download.

| System | Command |
| --- | --- |
| macOS | `shasum -a 256 "Agility_1.0.0_universal.dmg"` |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 ".\Agility_1.0.0_x64-setup.exe"` |
| Ubuntu | `sha256sum "Agility_1.0.0_amd64.deb"` |

**Publisher verification.** The Mac app uses a local ad hoc signature and has no Developer ID signature or Apple notarization. The Windows installer is unsigned. The Ubuntu package is distributed directly. A matching checksum checks the file against the release manifest. It cannot establish who published it. [macOS](https://support.apple.com/en-us/102445) or [Windows](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) may warn or block installation. Keep system protections enabled and stop if you cannot verify the source or your device policy prevents installation.

## Your first session

1. Choose **Create project**, give the project a name and choose **Create task**. Try a concrete title such as “Save a note offline”.
2. Choose **Start task** on Home. If you have several tasks, open the one you want on **Board**. A sprint is optional.
3. Before a break, choose **Pause task**. Type “Reopen the app and check the note” under **Next action** and choose **Save & pause**.
4. Open Agility again. Home puts the next action first. Choose **Resume task**, then **Move to Testing**. Open the card in Testing, check the result and choose **Mark done**.

For a reminder offline, open **Settings → Using Agility**. The **Getting started** and **Updating or changing computers** guides are built into the app.

## Use the workspace

1. Create a project, then choose **New task**. A title alone creates an Idea with Normal priority at the end of Backlog. Open the card to add a description, change its priority or start work.
2. **Backlog** lists open tasks in board order. **Board** starts with Backlog, Ready, In Progress, Testing and Done. Drag a card or open **Move** to change its position. Cards can skip stages, go back for fixes or reopen from Done.
3. **Pause task** leaves the card in place. Write a last result, next action or plain-text reference if useful. **Home** offers the last task started or resumed across projects, with your next action first. Click the task code to inspect it. Starting another task while one is in focus asks before switching.
4. **Resume task** opens that card on its board. Completing it removes it from Home and the open count. A restart ends active focus, so returning never records an automatic pause.

Long task lists show up to 50 tasks at a time. Use the range selector to jump to any group or **Next** to keep going. Search, counts, selections and ordering cover the whole list. After a keyboard move across ranges, focus follows the card.

Use **Quick capture** (the lightning bolt) to save a title as an idea in any active project's Backlog. Press Enter to save or Escape to cancel. You return to the same view, filter or open task, including any check you were typing. **New task** opens the full form. The **Shortcuts** button in the sidebar shows the available keys.

Press Tab at the start of the window for **Skip to content**. In the sidebar, move with Up and Down, jump with Home and End and open with Enter. The new heading receives focus, or the query field in Search. When the board is wider than the window, use **Scroll board left** and **Scroll board right**. With either arrow focused, use Left and Right to pan. Tab also moves through the cards. Save confirmations appear in the top bar.

| Shortcut | Action |
| --- | --- |
| Command or Ctrl + N | Quick capture from a page or task details. If there are no projects, create one. |
| Command or Ctrl + 1 through 9 | Go to Home, Projects, Backlog, Board, Sprint, Search, Roadmap, Journal or Insights. |
| Command or Ctrl + K | Open Search and focus the query. |
| ? or F1 | Open the shortcut guide outside text fields and dialogs. |
| Command or Ctrl + Shift + N | Create a project. |
| M on a card or row | Choose a column and exact position. |
| Option or Alt + arrow keys on Board or Backlog | Reorder up or down, or move to an adjacent column. |
| Escape in a note | Keep unfinished changes as a local draft. |
| Command or Ctrl + comma | Open Settings. |

Agility requests a draft save after 500 ms of idle time, every two seconds during continuous typing, and when leaving a field. An abrupt stop can lose keystrokes that have not reached disk. Home keeps confirmed text visible while a draft is pending. Use **Continue draft** to finish editing, or **Discard** to keep the last confirmed note. **Settings** lists all pending note drafts, including archived work. Resolve them before creating or restoring a backup.

Use **Projects → Archived** to restore a project with its tasks intact. Use **Backlog → Archived** to return a single task to the end of Backlog with its saved note.

## Find and organize work

Use **Edit task → Labels** to add comma-separated names such as `offline, release`. Repeated names are combined. Backlog and Search look for all the words you type across the project name, task code, title, description, column name, labels, planning level, acceptance criteria, blocker notes and saved resume note. Draft text stays out of results.

**Search** shows tasks across active projects. Combine a project, status, type, priority and label, then sort by board order, priority, title, creation time or last focus. Choose **Archived tasks** to find individual archived cards. Restore an archived project from **Projects** to search it again. Open any result to work on it or press **M** on an active result to move it. Sorting leaves your board untouched.

Choose **Save view** to name a search. **Saved views** always shows current matches. Adjust filters and choose **Update view** or **Save as new**. Deleting a view keeps its tasks. Labels and saved views travel with your workspace backup.

## Break down work

**New task → Planning** lets you choose the level independently of Idea, Feature or Bug. Keep an ordinary task or choose **Epic**, **User story** or **Subtask**. Use **Add story** from an epic or **Add subtask** from a story or ordinary task. The form fills in the parent and returns to it after saving. A story can stand alone. Each subtask needs one parent in the same project.

Open the parent or any child directly from the task. Progress counts immediate, unarchived children in Done. Archived links stay available with an Archived label. Moving a child leaves its parent's status, note and quality checks intact. Reassign linked children before making an incompatible level change.

Enter an optional estimate in whole minutes. Agility displays longer estimates in hours and minutes. Write one acceptance criterion per line and mark each outcome in task details. Reordering criteria preserves the results. Changing the wording resets that criterion. The project checklist and the decision to mark a task Done stay independent.

## Dependencies and blockers

Open **Dependencies and blockers** on a task. Select any prerequisites in the same project and choose **Save links**. Each link applies in one direction. Circular links are disabled. An unfinished prerequisite stays a blocker if archived. Restore it, complete it or unlink it. A Done prerequisite clears that part of the block until reopened.

For a delay outside the board, record the reason and an optional next step. **Clear manual blocker** removes that note when you save. The task stays blocked until every prerequisite reaches Done and the manual blocker is cleared. A parent link by itself imposes no work order.

Home, the board, the backlog, sprint lists and search results show the first blocker. **Search → Availability** filters open tasks. Inspect **Required by** to see what will become available after you finish, or what still has other blockers. Choose **Proceed anyway** to work on a blocked task. Agility keeps the links, focus-switch prompts and checklist confirmation in place.

## Customize the board

Open **Board → Customize board**. Rename a column, use the arrows to reorder it or add a column. Each project keeps its own layout. For example, add **Review**, select **Testing** as its stage and set its work-in-progress (WIP) limit to **1**. Move it next to Testing and choose **Save board**. On wider boards, use the left and right controls or scroll horizontally.

Each column has a stage that stays fixed after saving. The five original columns can be renamed and moved. New columns can share any stage. In Progress and Testing support pause and resume. Every Done column completes work, counts towards sprint progress and clears satisfied dependencies. The status filter in Search matches the underlying stage. Search by name to narrow it to one column.

A blank limit allows any number of tasks. A count of **1/1** means a column is full. Agility warns before a move, a new task, a restore from the archive or a layout change would exceed a limit. Choose **Go back** to revise the change or **Allow this change** to proceed once. The limit stays in place. You can reorder cards in an overfull column without another warning.

Remove an extra column or choose **Reset to defaults** to preview where the cards will go. Saving appends them to the original column for their stage in board order. Existing cards keep their order. New and restored tasks enter the original Backlog column under its current name. Closed sprints retain the column names recorded at review.

## Plan a sprint

Each project can have one draft or active sprint. You can keep using the board without a sprint.

1. Open **Sprint → Plan sprint** and write one goal. Choose **Work sessions** to review after a number of work sessions, starting at five. **Calendar date** sets a review day. **Goal only** lets you review when you can demonstrate the result or when the goal changes. All three keep the sprint open until you end it.
2. Choose **Save draft** to leave and return via **Continue planning**. A goal is enough to save a draft. **Cancel** or Escape drops unsaved changes. Use **New task** to add a card to Backlog, then select it in the planner.
3. Select open tasks and mark any extras **Optional**. Choose **Start sprint** with at least one essential task. Planning keeps the current task in focus and leaves all cards, checks and notes in place.
4. On Home or Board, open the sprint summary to see the plan. A filled flag marks essential work and an outlined flag marks optional work. Only essential tasks in Done count toward progress. You can open a task or press **M** to move it from the sprint list. **Edit sprint** lets you adjust the goal, target and remaining work.
5. Choose **Review sprint** to assess the goal. After closing, use **Plan sprint → Carry over** to select work left unfinished in the previous sprint that is still open today. Remove anything you want to leave for later.

Finishing a task before a draft starts removes it from the draft. A task completed during an active sprint stays in its group until reopened. Archiving a task removes it from the current plan. Restoring it returns it to Backlog. Earlier sprint results stay intact.

### Log a work session

When you finish a block of work, choose **Sprint → Log session**. Add an optional note about what changed, then confirm **Log session**. Each entry counts once, even if you work several times in a day. There is no timer. Pausing a task, switching projects, closing Agility and taking days off leave the count alone.

**Session log** shows the newest entry first, with the time you recorded it. To correct a mistake during an active sprint, choose the trash button beside that entry and confirm **Remove session**. This removes its session note and leaves task notes and checks intact.

Reaching the target is a reminder to review. Keep working, adjust the target, or finish the sprint when ready. Calendar and goal-only plans also accept sessions. **Edit sprint** preserves the log when switching plans. Ending a sprint makes its log read-only in **Past sprints**. The next sprint starts at zero.

### Review a sprint

1. Choose **Sprint → Review sprint** whenever you’re ready. Expand **Task results** to see the cards in each group and **Session log** to reread any entries. Try the feature before assessing the goal. All the planned tasks can be Done while the result still needs work.
2. Pick **Goal met**, **Partly met**, **Not met** or **Goal changed**. Both notes are optional. **Product result** records what works and what remains. **Next time** captures a change to your process and appears when you plan the next sprint.
3. To pause, choose **Save draft**. An outcome or either note is enough. **Continue review** reopens the saved fields with the latest task results. **Cancel** or Escape leaves the last saved version intact. To remove a saved review draft, empty both notes, reset the outcome to **Choose an outcome** and choose **Clear draft**. Changing the sprint goal clears a draft outcome and keeps the notes.
4. **Save and end sprint** requires an outcome. It saves the review, session log, groups, titles and columns in **Past sprints**. The review is read-only after closing. Cards stay on the board with their checks and notes. You decide what to carry forward.

For example, a sprint to find saved pages offline might finish with all essential cards Done. If accented names still fail, choose **Partly met**, record the missing case under **Product result** and write “Try multilingual data on day one” under **Next time**.

## Plan a version

Open **Roadmap → New version**. Give it a name, add one goal per line and set an optional target date. Add milestones and mark them complete in **Edit version**. Versions with target dates appear first. Each project has its own roadmap.

Select tasks by title, code or label. New selections are required by default. Clear **Required** for optional work. The version list counts all tasks. The detail view shows required progress and the draft, active and closed sprints that contain current scope. A task carried forward can appear in several sprints and counts once in the version.

Use **Move** beside a task to transfer it to another version or leave it unscheduled. This preserves its board position, focus and sprint history. Removing a plan keeps its tasks. A portable backup includes all version plans.

### Record a release

In **Roadmap → Review release**, add release checks, enter any known risks and select the completed tasks to mention in your changelog. **Save draft** lets you leave and come back, including after a failed check. Editing a check’s name resets its result to pending.

Required work must be Done. All release checks must pass. Inspect open milestones, dependencies, unmet criteria, skipped checks and unfinished optional work, then acknowledge any outstanding risks. Move work to a later version before shipping if you already know where it belongs. Otherwise, unfinished optional tasks become unscheduled.

**Record release** previews the final record. Confirm only after shipping. Agility locks the date, goals, milestones, completed work, sprint coverage, checks and accepted risks. Changes to tasks later leave this record intact. **Copy changelog** copies Markdown for the selected changes. Internal risks stay out of it. Recording a release is local and never publishes software.

## Find decisions and notes

Open **Journal** to search this project by words, task title or code. **New entry** records a decision, problem, solution or lesson. You can link it to a task, edit it or delete it later. The filter narrows the timeline by entry type. Search ignores case and accents.

The timeline also reads nonempty session notes, the latest confirmed note for each task, closed sprint reviews, shipped releases and completed retrospectives. These stay with their original records. Correcting a session or clearing a task note updates the journal. Drafts stay private to their editors. A release date has no assumed shipping time. Journal entries and task links travel in backups.

### Connect a local Git repository

Choose **Journal → Git → Connect repository** and select the root folder of a Git working tree. This optional feature uses the Git executable on your system PATH. Pick a task and browse any local branch to link the branch or individual commits. Search the latest 60 commits by ID or subject. Browsing a branch leaves your checkout and files alone. Agility never fetches, commits, checks out, pushes or reads file contents.

Task details list the selected links. Home shows up to three relevant commits when you return. It looks at a linked local branch when available, prioritizes linked commits and subjects mentioning the task code, then shows newer activity on that branch since your last note or activation. **Refresh** returns to the current branch.

If Git is missing or the folder moves, keep using your project. **Change folder** reconnects it. **Disconnect** keeps links available to read or remove. Only the chosen branch names and commit IDs are saved with your tasks. The local folder is removed from portable backups and recovery copies. After a restore, connect the checkout on this device again.

## Read Insights

Select **7 days**, **28 days** or **84 days**, including today in your local calendar. Select a day or week in the trend to inspect its completed tasks. Each successful move into Done is one completion, even after reopening. Reordering a Done card or retrying a save adds nothing. Earlier periods with no tracking show a dash.

- **Median cycle time** measures elapsed time from the first move into In Progress or Testing until Done. It includes time waiting, paused or back in the queue. Archiving discards an unfinished cycle. A direct move into Done counts toward throughput. Unknown starts and reversed clock readings stay out of the median.
- **Logged sessions** counts only the sessions you recorded in sprints. Multiple sessions can fall on one day. Agility never converts the gap between sessions into hours worked.
- **Sprint progress** uses essential work and shows the total alongside it. Select a past sprint to see the results frozen at closing.
- **Open work** shows the current board regardless of the selected dates. Select a blocker or debt item to inspect the task. Use **Technical debt** in the task editor to toggle the `debt` label. Labels like `tech-debt` and `technical debt` also count.

### Reflect and pick the next task

In **Insights → Retrospectives**, choose the whole project or a closed sprint. Review the last improvement and record how it went. For your first retrospective, Agility can bring forward a previous sprint’s **Next time** note. Write what helped or what got in the way, then pick one change to try. **Save draft** lets you continue later. **Finish retrospective** keeps a permanent record in Insights and Journal.

Open **Suggest a task** from Home or Insights. Enter available minutes or use a preset. Agility excludes archived, completed and blocked work. Within your budget it favors the most recently active task, sprint commitments, board stage and priority. Each suggestion explains the fit. Use **Another suggestion** to compare options or **Show unestimated tasks** to review work with no known duration. **View task** opens the card and leaves focus and board position unchanged.

## Define what Done means

1. Open **Projects** and choose the pencil beside a project. In **Definition of Done**, enter one check per line or choose **Use starter checks**. Leave the field empty to work without a project list.
2. The first move to In Progress, Testing or Done copies the current list onto the task. Editing the project later leaves that copy intact, even after the task reopens. For an older task that started without a list, choose **Use project checks** to add one.
3. Choose **Add check** on a card for a task-specific check. Use the pencil to rename or remove it. Renaming resets its result. If a project check matches an existing task check exactly, Agility keeps the result and lists it once as a project check.
4. Tick checks as you verify them. **Skip** records a separate result that you can undo. The board shows how many passed and how many were skipped. Space toggles a focused check. Completing all the checks leaves the card in its current column.
5. Choose **Mark done** in Testing or move the card to Done. If checks remain, review the list and choose **Go back** or **Skip remaining and mark done**. Reopen the task to change its results.

## Back up and recover

1. In **Settings**, save or discard unfinished notes, including drafts on archived work. Choose **Create backup** and pick a new `.agility` filename outside the app data folder. Wait for the verified save location before moving the file.
2. On the destination computer, choose **Restore backup**. Compare the date, example project and totals for projects, tasks, sprints, logged sessions and reviews. Expand **Compare versions, journal entries, Git links and retrospectives** for the additional totals. Journal counts include only manually written entries so that sessions and releases count once. Reviews and retrospectives include saved drafts. **Cancel** leaves everything unchanged. **Replace workspace** replaces all project data and keeps this device’s appearance.
3. To undo a restore, open **Settings → Recover previous workspace**. Preview any dated copy, newest first. If a copy cannot be read, select an earlier one. If Agility finds the workspace file missing at startup, **Recovery history** opens the same list.

Backups include board layouts and limits, task positions, dependencies and blockers, hierarchy, estimates, criteria, labels, saved views, sprint plans, session logs, reviews and drafts, project checklists, individual results, saved notes, archived work and references as text. They also contain roadmap versions, release history, journal entries, task links to Git, cycle history and retrospectives including drafts. Backup files are unencrypted, limited to 512 MiB and contain no linked files. After any restore, reconnect local Git folders in **Journal → Git**. Keep a separate backup in a private location. Local recovery copies live on the same device and accumulate as you restore. They cannot help if you lose that device.

### Upgrading from an earlier version

1. In the old app, finish any outstanding task notes. Open **Settings → Create backup** and keep the `.agility` file somewhere private, preferably on another device.
2. Quit Agility. Install the update using the same OS account. Keep the [app data folder](#local-data) in place.
3. Open Agility and check the version in **Settings**, then check your project, last task and next action. A normal update opens your existing data automatically. **Restore backup** replaces the entire workspace.
4. If startup fails, keep the original files and the backup. If a workspace is missing, check the OS account, app data location and available recovery history before replacing anything.

Agility 1.0 reads earlier backups by upgrading a temporary copy. The selected file stays unchanged. On first opening an older workspace, Agility validates the original, tests the upgrade on a temporary copy and saves a private `before-v15-<id>.sqlite3` in the [app data folder](#local-data) before upgrading the live database. That safety copy includes local drafts and settings. Keep it private. It is separate from portable backups and recovery history. Earlier sprints retain all recorded sessions. Older closed sprints show **No review recorded**.

Use v0.8.1 or later to open an upgraded workspace or a new backup. For an export compatible with an older release, create it with that release before upgrading.

## Run locally

Install Node.js 24, npm, [rustup](https://rustup.rs/) and the [Tauri desktop prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system. The Rust toolchain file applies inside this directory. Run these commands from the repository root.

```sh
cd desktop
npm ci
npm start
```

`npm start` launches the native window with hot reload. The Vite server runs on `127.0.0.1:1420`. The browser alone has no workspace access.

## Verify or build

Run these commands inside `desktop/`.

| Command | Result |
| --- | --- |
| `npm run check` | Check formatting, run React tests, type-check, build the interface, run Rust formatting, Clippy and SQLite tests. |
| `npm run check:dialogs` | Open a separate workspace for hands-on keyboard checks of the native file dialogs. |
| `npm run smoke` | Run five launches of the native webview using disposable data and a restricted search path. Verify resume, idle draft saving, a forced interruption, retrying Testing, canceling completion, individual checks, session logging and correction, review drafts, outcomes, carry-over, a goal-only sprint, saved searches, planning, dependencies, custom columns, scrolling, limit warnings, release planning, journal search, a moved Git folder, analytics, a retrospective draft and a suggestion. The fifth launch checks navigation, ordering and search with 5,003 tasks. Requires a graphical session. |
| `npm run package` | Build native packages for the host OS. Tauri places them under `src-tauri/target/release/bundle/` by default. |
| `npm run package:windows` | Build the Windows NSIS installer on Windows. |
| `npm run package:linux` | Build the Debian package on Linux. |
| `npm run format` | Format the frontend, tests and scripts. Run `cargo fmt --manifest-path src-tauri/Cargo.toml` for Rust. |

To build one Mac app for Intel and Apple Silicon, run the following in `desktop/` on macOS. The app is written to `src-tauri/target/universal-apple-darwin/release/bundle/macos/Agility.app`. Its disk image is in the adjacent `dmg/` folder.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run package:mac
```

The universal build uses [Tauri’s ad hoc signature](https://v2.tauri.app/distribute/sign/macos/). It requires no developer credentials.

The smoke test uses the host webview. In headless Linux environments, run `dbus-run-session -- xvfb-run -a npm run smoke` with the libraries listed in [the CI workflow](../.github/workflows/desktop.yml).

To test a local backup round trip without Tauri or a graphical session, run the following in `desktop/`.

```sh
cargo test --locked --no-default-features --manifest-path src-tauri/Cargo.toml --test portability -- --nocapture
```

[Desktop checks](../.github/workflows/desktop.yml) also transfer synthetic fixtures from macOS to Windows, Windows to Linux and Linux to macOS. Each receiving runner compares the restored workspace against the originating runner’s data, including ordering and timestamps, then undoes the restore. Each hosted runner then installs the package and launches the installed app three times. It checks a clean start, upgrades a synthetic workspace from schema 9 and opens it again. The checks compare the original rows, private safety copy and database integrity. They refuse to run over an existing profile. The same `.deb` also runs in an Ubuntu 26.10 amd64 container with a fresh user and a virtual display. Only synthetic backups and their expected data are shared between runners.

For a push to main whose commit subject begins with `Release Agility `, the workflow also retains the tested installers as short-lived build artifacts for two days. Two additional runners build 0.8.1, install it and open a test workspace. They apply the current Windows and Debian installers in place and verify that the executable changed while the workspace and safety copy stayed intact. The same Debian package goes through both a fresh install and an in-place upgrade in temporary Ubuntu 26.10 containers with a virtual display. Publication is manual. Before releasing, verify all jobs, compare each artifact against the SHA-256 printed by its installation check and use those files for the release manifest.

### Check the native file dialogs

Run `npm run check:dialogs` in `desktop/` with the development server stopped. Check that the window says **Agility Dialog Check — Test data only**. It uses the separate identifier `io.github.enesbrt.agility.dialogcheck` and keeps its test data between runs. Use fictional work and a new backup filename.

1. Create a test project and a task. In Settings, tab to **Create backup**. Press Enter, then Escape. Focus should return to **Create backup**. Press Enter again and save a new `.agility` file. Check the reported location.
2. Tab to **Restore backup**. Press Enter, Escape, then Enter again. The same picker should reopen. Choose the file you just saved.
3. Check the backup date and project, task and archive counts. **Cancel** should have focus. Press Enter. Focus should return to **Restore backup** and the original board should be unchanged.

Record the OS version, desktop environment and any step where focus or data differed. The hosted Windows and Linux smoke tests exercise the actual file choosers using a separate temporary project. They cancel and reopen each dialog, save a new backup, compare the preview totals and cancel the preview. The app verifies that keyboard focus returns and that the live revision stays unchanged. The Windows helper waits for its test process ID and operates only that process’s native dialog controls. Linux uses keyboard input on an isolated Xvfb display. Local smoke runs leave the desktop alone. Use the manual walkthrough to check physical keyboards, desktop themes and window managers.

## Local data

The app uses `io.github.enesbrt.agility` as its identifier. The default data folder contains `workspace.sqlite3`, a lock file, an initialization marker and any pre-restore copies in `recovery/`.

| OS | Default location |
| --- | --- |
| macOS | `~/Library/Application Support/io.github.enesbrt.agility/` |
| Windows | `%LOCALAPPDATA%\io.github.enesbrt.agility\` |
| Linux | `$XDG_DATA_HOME/io.github.enesbrt.agility/` or `~/.local/share/io.github.enesbrt.agility/` |

No account or network connection is needed after installation.

Development and packaged builds use the same local workspace. Use the automated tests for disposable data. To work with another copy manually, use a separate Tauri identifier. Never sync the live SQLite file between computers.
