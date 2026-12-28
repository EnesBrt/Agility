#[derive(Debug, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TaskCycle {
    pub task_id: String,
    pub started_at: Option<i64>,
    pub completed_at: Option<i64>,
}
