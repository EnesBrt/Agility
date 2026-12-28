import { levelNames, priorities, type Filters, type Project, type Task } from "./client";
import { blocked } from "./dependencies";
import { columnName } from "./view";
import { currentSprint } from "./sprints";

export const cleanSearch: Filters = {
  query: "",
  projectId: null,
  status: "all",
  kind: null,
  priority: null,
  label: null,
  sort: "board",
  availability: null,
};

export function uniqueLabels(values: string[]) {
  const labels = new Map<string, string>();
  for (const raw of values) {
    const name = raw.trim();
    if (name && !labels.has(name.toLowerCase())) labels.set(name.toLowerCase(), name);
  }
  return [...labels.values()];
}

export const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function matchText(query: string) {
  const words = fold(query.trim()).split(/\s+/).filter(Boolean);
  return (task: Task, project: Project) => {
    if (!words.length) return true;
    const text = fold(
      [
        task.code,
        task.title,
        columnName(project, task),
        task.description,
        task.links.reason,
        task.links.unblock,
        task.plan.level !== "task" ? levelNames[task.plan.level] : "",
        ...task.plan.criteria.map((item) => item.description),
        ...task.labels,
        project.name,
        task.note?.lastResult,
        task.note?.nextAction,
        task.note?.reference,
      ].join(" "),
    );
    return words.every((word) => text.includes(word));
  };
}

export function searchTasks(projects: Project[], filters: Filters) {
  const matches = matchText(filters.query);
  const { kind, label, status, priority, sort } = filters;
  const results: { project: Project; task: Task }[] = [];
  for (const project of projects) {
    if (filters.projectId && project.id !== filters.projectId) continue;
    const planned = status === "planned" && new Set(currentSprint(project)?.items.map((item) => item.taskId));
    for (const task of project.tasks) {
      if (task.archived !== (status === "archived")) continue;
      if (status === "open" && task.stage === "done") continue;
      if (planned && !planned.has(task.id)) continue;
      if (!["open", "all", "planned", "archived"].includes(status) && task.stage !== status) continue;
      if (
        filters.availability &&
        (task.archived ||
          task.stage === "done" ||
          blocked(project, task) !== (filters.availability === "blocked"))
      )
        continue;
      if (kind && task.kind !== kind) continue;
      if (priority && task.priority !== priority) continue;
      if (label && !task.labels.some((item) => item.toLowerCase() === label.toLowerCase())) continue;
      if (matches(task, project)) results.push({ project, task });
    }
  }
  // Sorting a fresh result list keeps equal keys in their original board positions.
  if (sort === "title") {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    results.sort((a, b) => collator.compare(a.task.title, b.task.title));
  } else if (sort === "priority") {
    results.sort((a, b) => priorities.indexOf(b.task.priority) - priorities.indexOf(a.task.priority));
  } else if (sort === "newest") {
    results.sort((a, b) => b.task.createdAt - a.task.createdAt);
  } else if (sort === "recent") {
    results.sort((a, b) => (b.task.lastActiveAt ?? -1) - (a.task.lastActiveAt ?? -1));
  }
  return results;
}
