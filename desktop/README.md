# Agility desktop

Agility is a personal desktop workspace for solo development. This first build lets you create and switch projects, edit goals, change appearance and transfer a workspace using a local backup. A fresh installation starts empty. Task tracking is still in the [separate prototype](../prototype).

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
| `npm run smoke` | Build with embedded assets, launch the native webview under a unique test identifier, inspect the new database and clean up the temporary workspace. Requires a graphical session. |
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
