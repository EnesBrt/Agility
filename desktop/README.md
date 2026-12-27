# Agility desktop

Agility is a local desktop workspace for solo development. A new installation starts empty. Projects, task order, notes and drafts live in SQLite on this device. The [design prototype](../prototype) has separate sample data.

## Use the workspace

1. Create a project, then choose **New task**. A title alone creates an Idea with Normal priority at the end of Backlog. Open the card to add a description, change its priority or start work.
2. **Backlog** lists open tasks in board order. **Board** includes Backlog, Ready, In Progress, Testing and Done. Drag a card or open **Move** to change its position. Cards can skip stages, go back for fixes or reopen from Done.
3. **Pause task** leaves the card in place. Write a last result, next action or plain-text reference if useful. **Home** offers the last task started or resumed across projects. Starting another task while one is in focus asks before switching.
4. **Resume task** opens that card on its board. Completing it removes it from Home and the open count. A restart ends active focus, so returning never records an automatic pause.

| Shortcut | Action |
| --- | --- |
| Command or Ctrl + N | Capture a task in the current project, or create a project outside a project view. |
| Command or Ctrl + Shift + N | Create a project. |
| M on a card or row | Choose a column and exact position. |
| Option or Alt + arrow keys | Reorder up or down, or move to an adjacent column. |
| Escape in a note | Keep unfinished changes as a local draft. |
| Command or Ctrl + comma | Open Settings. |

Drafts save after 500 ms of idle time and when leaving a field. An abrupt stop can lose keystrokes that have not reached disk. Home keeps confirmed text visible while a draft is pending. Use **Continue draft** to finish editing, or **Discard** to keep the last confirmed note. **Settings** lists all pending drafts, including archived work. Resolve them before creating or restoring a backup.

Use **Projects → Archived** to restore a project with its tasks intact. Use **Backlog → Archived** to return a single task to the end of Backlog with its saved note.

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
| `npm run smoke` | Run three offline launches of the native webview with an isolated test identifier. Verify task order, interruption recovery, resuming and completing a task, then check SQLite integrity and remove the temporary data. Requires a graphical session. |
| `npm run package` | Build native packages for the host OS. Tauri places them under `src-tauri/target/release/bundle/` by default. |
| `npm run format` | Format the frontend, tests and scripts. Run `cargo fmt --manifest-path src-tauri/Cargo.toml` for Rust. |

To build one Mac app for Intel and Apple Silicon, run the following in `desktop/` on macOS. The app is written to `src-tauri/target/universal-apple-darwin/release/bundle/macos/Agility.app`.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run package:mac
```

macOS packages use an ad hoc signature for local testing. They have no Developer ID signature or notarization for public distribution. See [Tauri’s macOS signing guide](https://v2.tauri.app/distribute/sign/macos/) for distribution options.

The smoke test uses the host webview. In headless Linux environments, run `dbus-run-session -- xvfb-run -a npm run smoke` with the libraries listed in [the CI workflow](../.github/workflows/desktop.yml).

## Local data

The app uses `io.github.enesbrt.agility` as its identifier. The default data folder contains `workspace.sqlite3`, a lock file, an initialization marker and any pre-restore copies in `recovery/`.

| OS | Default location |
| --- | --- |
| macOS | `~/Library/Application Support/io.github.enesbrt.agility/` |
| Windows | `%LOCALAPPDATA%\io.github.enesbrt.agility\` |
| Linux | `$XDG_DATA_HOME/io.github.enesbrt.agility/` or `~/.local/share/io.github.enesbrt.agility/` |

Use **Settings → Create backup** to transfer a verified `.agility` file. Choose a new filename each time. Backups are unencrypted and limited to 512 MiB. Store them privately. Restoring replaces the workspace after confirmation, keeps the device theme and saves the previous workspace for recovery. No account or network connection is needed after installation.

Development and packaged builds use the same local workspace. Use the automated tests for disposable data. To work with another copy manually, use a separate Tauri identifier. Never sync the live SQLite file between computers.
