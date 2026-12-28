import type { BoardColumn, Home, Project, TaskAction } from "./client";
import { columnKey, defaultColumns, locate } from "./view";

export type BoardAction = Extract<TaskAction, { type: "configureBoard" | "move" | "add" | "archive" }>;
export function affectsBoard(action: TaskAction): action is BoardAction {
  return (
    action.type === "configureBoard" ||
    action.type === "move" ||
    action.type === "add" ||
    action.type === "archive"
  );
}

export function columnIssue(columns: BoardColumn[]) {
  const names = new Set<string>();
  for (const column of columns) {
    const name = column.name.trim().toLowerCase();
    if (!name) return "Give every column a name.";
    if (names.has(name)) return "Give each column a different name.";
    names.add(name);
    const role = defaultColumns().find((c) => c.name.toLowerCase() === name);
    if (role && role.stage !== column.stage)
      return "Only a column in the " + role.name + " stage can use that name.";
    if (
      column.limit !== null &&
      (!Number.isInteger(column.limit) || column.limit < 1 || column.limit > 2147483647)
    )
      return "Use a positive whole number for each limit or leave it blank.";
  }
}

export function counts(project: Project, columns = project.columns) {
  const result = new Map(columns.map((c) => [c.id, 0]));
  for (const task of project.tasks) {
    if (task.archived) continue;
    const key = columnKey(task);
    const target = result.has(key) ? key : task.stage;
    result.set(target, (result.get(target) ?? 0) + 1);
  }
  return result;
}

export function limitWarnings(home: Home, action: BoardAction) {
  const project =
    "projectId" in action
      ? home.projects.find((p) => p.id === action.projectId)
      : locate(home, action.id)?.project;
  if (!project || action.proceedLimit || (action.type === "archive" && action.archived)) return [];
  const columns = action.type === "configureBoard" ? action.columns : project.columns;
  if (!columns.some((c) => c.limit !== null)) return [];
  const before = counts(project);
  const after = counts(project, columns);
  if (action.type !== "configureBoard") {
    const id = action.type === "move" ? (action.columnId ?? action.stage) : "backlog";
    if (action.type === "move") {
      const task = project.tasks.find((t) => t.id === action.id);
      if (!task || columnKey(task) === id) return [];
    }
    after.set(id, (after.get(id) ?? 0) + 1);
  }
  return columns.flatMap((col) => {
    const total = after.get(col.id) ?? 0;
    if (col.limit === null || total <= col.limit) return [];
    const prior = project.columns.find((c) => c.id === col.id);
    if (total <= (before.get(col.id) ?? 0) && prior?.limit != null && col.limit >= prior.limit) return [];
    return [col.name + " · " + total + " tasks with a limit of " + col.limit];
  });
}
