#[cfg(feature = "desktop")]
mod commands;
pub mod domain;
pub mod repository;
pub mod storage;
#[cfg(feature = "desktop")]
mod workspace;

#[cfg(feature = "desktop")]
use tauri::Manager;

#[cfg(feature = "desktop")]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::editor::CloseGuard::default())
        .on_page_load(|webview, _| {
            webview.state::<commands::editor::CloseGuard>().reset();
        })
        .setup(|app| {
            let root = app.path().app_local_data_dir()?;
            app.manage(workspace::Workspace::start(root)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::load_home,
            commands::choose_repository,
            commands::read_repository,
            commands::save_project,
            commands::open_project,
            commands::task_action,
            commands::sprint_action,
            commands::set_project_archived,
            commands::editor::begin_note_edit,
            commands::editor::save_draft,
            commands::editor::finish_note,
            commands::set_appearance,
            commands::create_backup,
            commands::list_recovery,
            commands::preview_restore,
            commands::cancel_restore,
            commands::apply_restore,
        ])
        .build(tauri::generate_context!())
        .expect("Could not start Agility")
        .run(commands::editor::handle_close);
}
