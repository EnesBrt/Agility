mod common;
use agility::{
    domain::{Error, Filters, Kind, Priority, Stage, TaskAction, ViewOrder},
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn view(project: Uuid, name: &str, id: Option<Uuid>) -> TaskAction {
    TaskAction::SaveView {
        id,
        name: name.into(),
        filters: Filters {
            availability: Some(agility::domain::Availability::Available),
            query: "Café".into(),
            project_id: Some(project),
            kind: Some(Kind::Feature),
            status: "open".into(),
            priority: Some(Priority::High),
            label: Some("À tester".into()),
            sort: ViewOrder::Priority,
        },
    }
}

#[test]
fn views_and_labels_are_durable_without_reordering_cards_or_switching_focus() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(tmp.path()).unwrap();
    let p = project(&mut store, "Work");
    let t = add(&mut store, p, "First");
    let other = add(&mut store, p, "Second");
    commit(&mut store, movement(other, Stage::InProgress, None, None));
    finish(
        &mut store,
        other,
        agility::domain::Finish::Save {
            note: agility::domain::NoteChange::Replace {
                fields: agility::domain::Fields {
                    last_result: "Reopened".into(),
                    next_action: "Run tests".into(),
                    reference: String::new(),
                },
            },
            pause: false,
        },
    );
    let mut details = input("First");
    details.labels = vec![" À tester ".into(), "東京".into()];
    let labeled = commit(&mut store, TaskAction::Edit { id: t, details });
    assert_eq!(labeled.projects[0].tasks[0].labels, ["À tester", "東京"]);
    let home = commit(&mut store, view(p, "Upcoming", None));
    assert_eq!(home.projects, labeled.projects);
    assert_eq!(home.focus_id, Some(other.to_string()));
    let id = home.views[0].id.parse().unwrap();
    let request = change(&home.version);
    let rename = view(p, "Next week", Some(id));
    store.task_action(request.clone(), rename.clone()).unwrap();
    let updated = store.task_action(request, rename).unwrap();
    assert_eq!(updated.views.len(), 1);
    assert_eq!(updated.views[0].name, "Next week");
    assert_eq!(updated.views[0].id, id.to_string());
    drop(store);
    let mut store = Store::open(tmp.path()).unwrap();
    let reopened = store.home().unwrap();
    assert_eq!(reopened.views, updated.views);
    assert_eq!(reopened.projects, updated.projects);
    let removed = commit(&mut store, TaskAction::RemoveView { id });
    assert!(removed.views.is_empty());
    assert_eq!(removed.projects, reopened.projects);
}

#[test]
fn invalid_filters_and_duplicate_labels_or_names_roll_back_the_whole_edit() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(tmp.path()).unwrap();
    let p = project(&mut store, "Tools");
    let t = add(&mut store, p, "Fix");
    commit(&mut store, view(p, "One", None));
    let home = commit(&mut store, view(p, "Two", None));
    let revision = &home.version;
    let mut details = input("Changed");
    details.labels = vec!["Test".into(), "TEST".into()];
    let mut malformed = view(p, "Bad", None);
    if let TaskAction::SaveView { filters, .. } = &mut malformed {
        filters.status = "unknown".into();
    }
    for (action, error) in [
        (TaskAction::Edit { id: t, details }, Error::InvalidLabels),
        (
            view(p, "  ONE  ", Some(home.views[1].id.parse().unwrap())),
            Error::DuplicateView,
        ),
        (view(Uuid::new_v4(), "Outside", None), Error::InvalidView),
        (view(p, "a\0b", None), Error::InvalidView),
        (malformed, Error::InvalidView),
        (
            TaskAction::RemoveView { id: Uuid::new_v4() },
            Error::InvalidView,
        ),
    ] {
        assert_eq!(
            store.task_action(change(revision), action).unwrap_err(),
            error
        );
        let current = store.home().unwrap();
        assert_eq!(current.version, *revision);
        assert_eq!(current.projects, home.projects);
        assert_eq!(current.views, home.views);
    }
}

#[test]
fn a_backup_with_bad_search_data_cannot_be_previewed() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("db")).unwrap();
    let p = project(&mut store, "Tools");
    let mut details = input("Find me");
    details.labels = vec!["Needs test".into()];
    commit(
        &mut store,
        TaskAction::Add {
            proceed_limit: false,
            project_id: p,
            details,
        },
    );
    let home = commit(&mut store, view(p, "View", None));
    for (index, sql) in [
        "UPDATE task_labels SET position=3",
        "UPDATE task_labels SET label=' needs trim'",
        "UPDATE task_labels SET label=cast(x'80' as text)",
        "UPDATE saved_views SET name='bad'||char(10)||'name'",
        "UPDATE saved_views SET query='bad'||char(0)||'query'",
        "UPDATE saved_views SET id='not a UUID'",
    ]
    .iter()
    .enumerate()
    {
        let backup = tmp.path().join(format!("bad-{index}.agility"));
        store.create_backup(&backup).unwrap();
        Connection::open(&backup)
            .unwrap()
            .execute_batch(sql)
            .unwrap();
        assert_eq!(
            store.preview_restore(&backup).unwrap_err(),
            Error::InvalidBackup
        );
        assert_eq!(store.home().unwrap().version, home.version);
    }
}
