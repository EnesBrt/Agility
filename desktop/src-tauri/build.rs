#[cfg(not(feature = "desktop"))]
fn main() {}

#[cfg(feature = "desktop")]
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "load_home",
            "choose_repository",
            "read_repository",
            "save_project",
            "open_project",
            "task_action",
            "sprint_action",
            "set_project_archived",
            "begin_note_edit",
            "save_draft",
            "finish_note",
            "set_appearance",
            "create_backup",
            "list_recovery",
            "preview_restore",
            "cancel_restore",
            "apply_restore",
        ]),
    ))
    .expect("Failed to build the Agility desktop manifest");
}
