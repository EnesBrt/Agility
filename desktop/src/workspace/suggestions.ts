import type { Project, Task } from "./client";
import { blocked } from "./dependencies";
import { estimateText } from "./planning";
import { sprintRoles } from "./sprints";
import { columnName } from "./view";

const priority = { high: 0, normal: 1, low: 2 };
const stage = { in_progress: 0, testing: 0, ready: 1, backlog: 2, done: 3 };

export function suggestions(project: Project, minutes: number) {
  const open = project.tasks.filter((t) => !t.archived && t.stage !== "done");
  const available = open.filter((t) => !blocked(project, t));
  const roles = sprintRoles(project);
  const parents = new Set(open.map((t) => t.plan.parentId).filter(Boolean));
  // No score is shown or stored. Preserve board order after these tie-breaks.
  function rank(t: Task) {
    const role = roles.get(t.id);
    return [
      t.id === project.resumeId ? 0 : 1,
      role ? (role.optional ? 1 : 0) : 2,
      stage[t.stage],
      priority[t.priority],
      parents.has(t.id) ? 1 : 0,
    ];
  }
  function explain(task: Task) {
    const role = roles.get(task.id);
    const estimate = task.plan.estimateMinutes;
    const reason =
      estimate !== null
        ? "Estimated at " + estimateText(estimate) + ", within the " + estimateText(minutes) + " available."
        : "No estimate yet. Check the scope before starting.";
    const reasons = [
      reason,
      "No open blockers.",
      task.id === project.resumeId ? "Your most recent work." : "",
      role ? role.label + "." : "",
      columnName(project, task) + " · " + task.priority + " priority.",
      parents.has(task.id) ? "Has unfinished child tasks." : "",
    ].filter(Boolean);
    return { task, reasons };
  }
  const ordered = available
    .map((task) => ({ task, rank: rank(task) }))
    .sort((a, b) => {
      for (let i = 0; i < a.rank.length; i++) {
        const delta = a.rank[i]! - b.rank[i]!;
        if (delta) return delta;
      }
      return 0;
    });
  return {
    fit: ordered
      .filter(({ task: t }) => t.plan.estimateMinutes !== null && t.plan.estimateMinutes <= minutes)
      .map(({ task }) => explain(task)),
    unknown: ordered
      .filter(({ task: t }) => t.plan.estimateMinutes === null)
      .map(({ task }) => explain(task)),
    blocked: open.length - available.length,
    open: open.length,
  };
}
