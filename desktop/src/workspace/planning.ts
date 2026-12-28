import { levelNames, type Level, type Plan, type Project, type Task } from "./client";

export const emptyPlan: Plan = { level: "task", parentId: null, estimateMinutes: null, criteria: [] };

export function hasPlan(plan: Plan) {
  return plan.level !== "task" || plan.estimateMinutes !== null || plan.criteria.length > 0;
}

export function childLevel(parent: Task): Level {
  return parent.plan.level === "epic" ? "story" : "subtask";
}

export function canLink(level: Level, parent: Level) {
  return (
    (level === "story" && parent === "epic") ||
    (level === "subtask" && (parent === "task" || parent === "story"))
  );
}

// Unchanged criteria keep their result even when reordered. Rewriting one
// makes it an unverified requirement again.
export function readCriteria(text: string, original: Plan["criteria"]): Plan["criteria"] {
  const previous = new Map(original.map((c) => [c.description, c.met]));
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((description) => ({ description, met: previous.get(description) ?? false }));
}

export function estimateText(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && hours + "h", rest && rest + "m"].filter(Boolean).join(" ");
}

export function planText(task: Task) {
  const { level, estimateMinutes, criteria } = task.plan;
  return [
    level !== "task" ? levelNames[level] : "",
    estimateMinutes && estimateText(estimateMinutes),
    criteria.length && criteria.filter((c) => c.met).length + "/" + criteria.length + " accepted",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function family(project: Project, task: Task) {
  const parent = project.tasks.find((t) => t.id === task.plan.parentId);
  const children = project.tasks.filter((t) => t.plan.parentId === task.id);
  const active = children.filter((t) => !t.archived);
  const complete = active.filter((t) => t.stage === "done").length;
  return { parent, children, count: active.length, complete };
}
