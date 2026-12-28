pub mod editor;

use std::path::PathBuf;

use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use time::{OffsetDateTime, macros::format_description};
use uuid::Uuid;

use crate::domain::{
    Appearance, Change, Error, Home, Preview, ProjectInput, RecoveryCopy, Result, SprintAction,
    TaskAction, Version,
};
use crate::workspace::Workspace;

#[tauri::command]
pub async fn load_home(workspace: State<'_, Workspace>) -> Result<Home> {
    workspace.run(|store| store.home()).await
}

#[tauri::command]
pub async fn save_project(
    workspace: State<'_, Workspace>,
    change: Change,
    project: ProjectInput,
) -> Result<Home> {
    workspace
        .run(move |store| store.save_project(change, project))
        .await
}

#[tauri::command]
pub async fn open_project(
    workspace: State<'_, Workspace>,
    change: Change,
    id: Uuid,
) -> Result<Home> {
    workspace
        .run(move |store| store.open_project(change, id))
        .await
}

#[tauri::command]
pub async fn sprint_action(
    workspace: State<'_, Workspace>,
    change: Change,
    action: SprintAction,
) -> Result<Home> {
    workspace
        .run(move |store| store.sprint_action(change, action))
        .await
}

#[tauri::command]
pub async fn task_action(
    workspace: State<'_, Workspace>,
    change: Change,
    action: TaskAction,
) -> Result<Home> {
    workspace
        .run(move |store| store.task_action(change, action))
        .await
}

#[tauri::command]
pub async fn set_project_archived(
    workspace: State<'_, Workspace>,
    change: Change,
    id: Uuid,
    archived: bool,
) -> Result<Home> {
    workspace
        .run(move |store| store.set_project_archived(change, id, archived))
        .await
}

#[tauri::command]
pub async fn choose_repository(
    window: WebviewWindow,
    workspace: State<'_, Workspace>,
    change: Change,
    project_id: Uuid,
    disconnect: bool,
) -> Result<Option<Home>> {
    let selected = if disconnect {
        None
    } else {
        let selection = tauri::async_runtime::spawn_blocking(move || {
            let folder = window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Connect local Git repository")
                .blocking_pick_folder();
            folder
                .map(|folder| {
                    let path = folder.into_path().map_err(|_| Error::InvalidRepository)?;
                    crate::repository::LocalRepository::select(&path)
                })
                .transpose()
        })
        .await
        .map_err(|_| Error::Unavailable)??;
        let Some(local) = selection else {
            return Ok(None);
        };
        Some(local)
    };
    workspace
        .run(move |store| store.set_repository(change, project_id, selected))
        .await
        .map(Some)
}

#[tauri::command]
pub async fn read_repository(
    workspace: State<'_, Workspace>,
    project_id: Uuid,
    branch: Option<String>,
    task_id: Option<Uuid>,
) -> Result<crate::domain::RepositoryView> {
    let request = workspace
        .run(move |store| store.history_request(project_id, branch, task_id))
        .await?;
    tauri::async_runtime::spawn_blocking(move || request.read())
        .await
        .map_err(|_| Error::GitUnavailable)?
}

#[tauri::command]
pub async fn set_appearance(
    workspace: State<'_, Workspace>,
    appearance: Appearance,
) -> Result<Home> {
    workspace
        .run(move |store| store.set_appearance(appearance))
        .await
}

async fn choose_file(window: WebviewWindow, save: bool) -> Result<Option<PathBuf>> {
    tauri::async_runtime::spawn_blocking(move || {
        let picker = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("Agility backup", &["agility"]);
        let selection = if save {
            let stamp = OffsetDateTime::now_utc()
                .format(format_description!(
                    "[year]-[month]-[day] [hour]-[minute]-[second] UTC"
                ))
                .map_err(|_| Error::Storage)?;
            picker
                .set_title("Create a backup")
                .set_file_name(format!("Agility {stamp}.agility"))
                .blocking_save_file()
        } else {
            picker
                .set_title("Choose an Agility backup")
                .blocking_pick_file()
        };
        let Some(file) = selection else {
            return Ok(None);
        };
        let mut path = file.into_path().map_err(|_| Error::Storage)?;
        if save && path.extension().is_none() {
            path.set_extension("agility");
        }
        Ok(Some(path))
    })
    .await
    .map_err(|_| Error::Unavailable)?
}

#[tauri::command]
pub async fn create_backup(
    window: WebviewWindow,
    workspace: State<'_, Workspace>,
) -> Result<Option<String>> {
    let Some(path) = choose_file(window, true).await? else {
        return Ok(None);
    };
    workspace
        .run(move |store| {
            store.create_backup(&path)?;
            Ok(Some(path.display().to_string()))
        })
        .await
}

#[tauri::command]
pub async fn list_recovery(workspace: State<'_, Workspace>) -> Result<Vec<RecoveryCopy>> {
    workspace.run(|store| store.list_recovery()).await
}

#[tauri::command]
pub async fn preview_restore(
    window: WebviewWindow,
    workspace: State<'_, Workspace>,
    recovery_id: Option<Uuid>,
    current: Option<Version>,
) -> Result<Option<Preview>> {
    if let Some(id) = recovery_id {
        return workspace
            .run(move |store| {
                store.check_restore_base(current.as_ref())?;
                store.preview_recovery(id).map(Some)
            })
            .await;
    }
    let Some(path) = choose_file(window, false).await? else {
        return Ok(None);
    };
    workspace
        .run(move |store| {
            store.check_restore_base(current.as_ref())?;
            store.preview_restore(&path).map(Some)
        })
        .await
}

#[tauri::command]
pub async fn cancel_restore(workspace: State<'_, Workspace>, token: Uuid) -> Result<()> {
    workspace
        .run(move |store| {
            store.cancel_restore(token);
            Ok(())
        })
        .await
}

#[tauri::command]
pub async fn apply_restore(workspace: State<'_, Workspace>, token: Uuid) -> Result<Home> {
    workspace.run(move |store| store.apply_restore(token)).await
}
