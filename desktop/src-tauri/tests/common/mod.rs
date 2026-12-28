use agility::{
    domain::{
        Change, Details, Edit, Finish, Home, Kind, Priority, ProjectInput, Stage, TaskAction,
        Version,
    },
    storage::Store,
};
use uuid::Uuid;

pub fn change(version: &Version) -> Change {
    Change {
        version: version.clone(),
        operation_id: Uuid::new_v4(),
    }
}

pub fn input(title: &str) -> Details {
    Details {
        plan: Default::default(),
        labels: vec![],
        title: title.into(),
        description: String::new(),
        kind: Kind::Idea,
        priority: Priority::Normal,
    }
}

pub fn movement(
    id: Uuid,
    stage: Stage,
    before: Option<Uuid>,
    confirm_focus: Option<Uuid>,
) -> TaskAction {
    TaskAction::Move {
        column_id: None,
        proceed_limit: false,
        proceed_blocked: false,
        id,
        stage,
        before,
        confirm_focus,
        skip_pending: false,
    }
}

pub fn project(store: &mut Store, name: &str) -> Uuid {
    store
        .save_project(
            change(&store.home().unwrap().version),
            ProjectInput {
                id: None,
                name: name.into(),
                goal: "Ship".into(),
                definition: None,
            },
        )
        .unwrap()
        .projects[0]
        .id
        .parse()
        .unwrap()
}

pub fn commit(store: &mut Store, action: TaskAction) -> Home {
    store
        .task_action(change(&store.home().unwrap().version), action)
        .unwrap()
}

pub fn add(store: &mut Store, project_id: Uuid, title: &str) -> Uuid {
    let home = commit(
        store,
        TaskAction::Add {
            proceed_limit: false,
            project_id,
            details: input(title),
        },
    );
    let key = project_id.to_string();
    home.projects
        .iter()
        .find(|p| p.id == key)
        .unwrap()
        .tasks
        .iter()
        .rfind(|task| !task.archived && task.stage == Stage::Backlog)
        .unwrap()
        .id
        .parse()
        .unwrap()
}

pub fn editor(store: &mut Store, id: Uuid) -> Edit {
    let token = store
        .begin_note_edit(store.home().unwrap().version, id)
        .unwrap();
    Edit {
        id,
        token,
        sequence: 1,
    }
}

pub fn finish(store: &mut Store, id: Uuid, finish: Finish) -> Home {
    let edit = editor(store, id);
    store
        .finish_note(change(&store.home().unwrap().version), edit, finish)
        .unwrap()
}
