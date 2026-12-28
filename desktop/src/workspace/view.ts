import type { Fields, Home, Project, Stage, Task } from "./client";

export const stageNames: Record<Stage, string> = {
  backlog: "Backlog",
  ready: "Ready",
  in_progress: "In Progress",
  testing: "Testing",
  done: "Done",
};

export const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
export const column = (project: Project, stage: Stage) =>
  project.tasks.filter((item) => !item.archived && item.stage === stage);

export function locate(home: Home, id: string | null) {
  if (!id) return;
  for (const project of [...home.projects, ...home.archivedProjects]) {
    const task = project.tasks.find((item) => item.id === id);
    if (task) return { project, task };
  }
}

export const countLabel = (count: number) => `${count} open ${count === 1 ? "task" : "tasks"}`;

export function checkProgress(task: Task) {
  const total = task.checks.length;
  const passed = task.checks.filter((check) => check.status === "passed").length;
  const skipped = task.checks.filter((check) => check.status === "skipped").length;
  const suffix = skipped ? " · " + skipped + " skipped" : "";
  const text = passed + " of " + total + (total === 1 ? " check passed" : " checks passed") + suffix;
  return { total, passed, skipped, suffix, text };
}

// A direct move to Done can take the first snapshot. Include those checks in
// the prompt without counting a task-specific check with the same label twice.
export function pendingChecks(project: Project, task: Task) {
  const existing = new Set(task.checks.map((check) => check.label));
  const incoming = task.checksStarted ? [] : project.definition.filter((item) => !existing.has(item));
  return [
    ...incoming,
    ...task.checks.filter((check) => check.status === "pending").map((check) => check.label),
  ];
}

export function age(time: number, now = Date.now()) {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 0 || minutes >= 30 * 1440) return new Date(time).toLocaleDateString();
  if (minutes < 1) return "just now";
  const [value, unit] =
    minutes >= 1440
      ? [Math.floor(minutes / 1440), "day"]
      : minutes >= 60
        ? [Math.floor(minutes / 60), "hour"]
        : [minutes, "minute"];
  return `${value} ${unit}${value === 1 ? "" : "s"} ago`;
}

export const emptyFields: Fields = { lastResult: "", nextAction: "", reference: "" };

export function noteFields(task: Task): Fields {
  const { lastResult, nextAction, reference } = task.draft ?? task.note ?? emptyFields;
  return { lastResult, nextAction, reference };
}

export const sameFields = (a: Fields, b: Fields) =>
  a.lastResult === b.lastResult && a.nextAction === b.nextAction && a.reference === b.reference;
