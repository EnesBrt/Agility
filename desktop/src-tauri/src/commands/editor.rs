use std::sync::Mutex;

use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent, ipc::Channel};
use uuid::Uuid;

use crate::domain::{Change, Edit, Fields, Finish, Home, Result, Version};
use crate::workspace::Workspace;

struct Editor {
    token: Uuid,
    on_close: Channel<()>,
    closing: bool,
}

/// Give the one open note editor time to flush the last keystrokes before
/// destroying the webview, including when Quit comes from the macOS menu.
#[derive(Default)]
pub struct CloseGuard(Mutex<Option<Editor>>);

impl CloseGuard {
    pub fn reset(&self) {
        *self.0.lock().unwrap() = None;
    }

    fn pending(&self) -> bool {
        let mut state = self.0.lock().unwrap();
        let Some(editor) = state.as_mut() else {
            return false;
        };
        editor.closing = editor.on_close.send(()).is_ok();
        editor.closing
    }

    fn finished(&self, token: Uuid, success: bool) -> bool {
        let mut state = self.0.lock().unwrap();
        let Some(editor) = state.as_mut().filter(|editor| editor.token == token) else {
            return false;
        };
        if !success {
            editor.closing = false;
            return false;
        }
        state.take().is_some_and(|editor| editor.closing)
    }
}

pub fn handle_close(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::WindowEvent {
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } if app.state::<CloseGuard>().pending() => api.prevent_close(),
        RunEvent::ExitRequested {
            code: None, api, ..
        } if app.state::<CloseGuard>().pending() => api.prevent_exit(),
        _ => (),
    }
}

#[tauri::command]
pub async fn begin_note_edit(
    workspace: State<'_, Workspace>,
    guard: State<'_, CloseGuard>,
    version: Version,
    id: Uuid,
    on_close: Channel<()>,
) -> Result<Uuid> {
    let token = workspace
        .run(move |store| store.begin_note_edit(version, id))
        .await?;
    *guard.0.lock().unwrap() = Some(Editor {
        token,
        on_close,
        closing: false,
    });
    Ok(token)
}

#[tauri::command]
pub async fn save_draft(
    workspace: State<'_, Workspace>,
    change: Change,
    edit: Edit,
    fields: Fields,
) -> Result<Version> {
    workspace
        .run(move |store| store.save_draft(change, edit, fields))
        .await
}

#[tauri::command]
pub async fn finish_note(
    app: AppHandle,
    workspace: State<'_, Workspace>,
    guard: State<'_, CloseGuard>,
    change: Change,
    edit: Edit,
    finish: Finish,
) -> Result<Home> {
    let result = workspace
        .run(move |store| store.finish_note(change, edit, finish))
        .await;
    if guard.finished(edit.token, result.is_ok()) {
        app.exit(0);
    }
    result
}
