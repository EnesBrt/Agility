import type { Project, Task } from "./client";

interface Graph {
  tasks: Map<string, Task>;
  downstream: Map<string, Task[]>;
}
// Each immutable workspace response owns its own lookup tables. Building
// them once avoids scanning a large board for each card and each keystroke.
const graphs = new WeakMap<Project, Graph>();
function graph(project: Project) {
  const cached = graphs.get(project);
  if (cached) return cached;
  const tasks = new Map(project.tasks.map((t) => [t.id, t]));
  const downstream = new Map<string, Task[]>();
  for (const task of project.tasks) {
    for (const id of task.links.dependsOn) {
      const group = downstream.get(id) ?? [];
      group.push(task);
      downstream.set(id, group);
    }
  }
  const result = { tasks, downstream };
  graphs.set(project, result);
  return result;
}

export function prerequisites(project: Project, task: Task) {
  const { tasks } = graph(project);
  return task.links.dependsOn.map((id) => tasks.get(id)!).filter(Boolean);
}
export function dependents(project: Project, task: Task) {
  return graph(project).downstream.get(task.id) ?? [];
}

export function wouldCycle(project: Project, task: Task) {
  const closed = new Set<string>([task.id]);
  const stack = [task];
  while (stack.length) {
    for (const child of dependents(project, stack.pop()!)) {
      if (closed.has(child.id)) continue;
      closed.add(child.id);
      stack.push(child);
    }
  }
  return closed;
}

export function blockers(project: Project, task: Task) {
  const unmet = prerequisites(project, task).filter((t) => t.stage !== "done");
  const items = unmet.map((t) => t.code + " · " + t.title + (t.archived ? " (archived)" : ""));
  if (task.links.reason) items.unshift(task.links.reason);
  return items;
}
export function blocked(project: Project, task: Task) {
  return !!task.links.reason || prerequisites(project, task).some((t) => t.stage !== "done");
}
export function blockText(project: Project, task: Task) {
  if (task.stage === "done") return "";
  const reasons = blockers(project, task);
  return reasons.length
    ? "Blocked · " + reasons[0] + (reasons.length > 1 ? " +" + (reasons.length - 1) : "")
    : "";
}
export function becomesAvailable(project: Project, prerequisite: Task) {
  return dependents(project, prerequisite).filter(
    (task) =>
      !task.archived &&
      task.stage !== "done" &&
      !task.links.reason &&
      prerequisites(project, task).every((t) => t.id === prerequisite.id || t.stage === "done"),
  );
}
