import type { Assessment, GoalOutcome, Project, Review, Sprint, Task } from "./client";

export const outcomeLabels: Record<GoalOutcome, string> = {
  met: "Goal met",
  partial: "Partly met",
  unmet: "Not met",
  changed: "Goal changed",
};

export function hasReview(assessment: Assessment) {
  return !!(assessment.outcome || assessment.result.trim() || assessment.improvement.trim());
}

export function currentSprint(project: Project) {
  const latest = project.sprints[0];
  return latest?.endedAt === null ? latest : undefined;
}

export type SprintRole = { label: string; optional: boolean };

export function sprintRoles(project: Project) {
  const plan = currentSprint(project);
  const roles = new Map<string, SprintRole>();
  if (plan?.startedAt != null) {
    for (const item of plan.items) {
      roles.set(item.taskId, {
        label: "Sprint " + plan.number + " · " + (item.optional ? "Optional" : "Essential"),
        optional: item.optional,
      });
    }
  }
  return roles;
}

export function localDay(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function reviewLabel(review: Review) {
  if (review.type === "goal") return "Goal only";
  if (review.type === "sessions") {
    return review.count + (review.count === 1 ? " work session" : " work sessions");
  }
  // Parse and format in the same zone. A review day is independent of device time.
  return new Date(review.date + "T00:00:00Z").toLocaleDateString(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

export function sessionTargetReached(sprint: Sprint) {
  return sprint.review.type === "sessions" && sprint.sessions.length >= sprint.review.count;
}

export function reviewPrompt(sprint: Sprint, today: string) {
  if (sprint.startedAt === null || sprint.endedAt !== null) return "";
  if (sprint.assessment) return "Review draft";
  if (sessionTargetReached(sprint)) return "Target reached";
  if (sprint.review.type === "date" && sprint.review.date <= today) {
    return sprint.review.date === today ? "Review today" : "Review due";
  }
  return "";
}

export function shortSessionCount(sprint: Sprint) {
  const logged = sprint.sessions.length;
  if (!logged) return "";
  if (sprint.review.type === "sessions") return logged + "/" + sprint.review.count + " sessions";
  return logged + (logged === 1 ? " session" : " sessions");
}

export function sessionCount(sprint: Sprint) {
  const count = sprint.sessions.length;
  const target = sprint.review.type === "sessions" ? sprint.review.count : null;
  if (target !== null && count <= target) {
    return count + " of " + target + (target === 1 ? " session logged" : " sessions logged");
  }
  return (
    count +
    (count === 1 ? " session logged" : " sessions logged") +
    (target === null ? "" : " · Target " + target)
  );
}

export function sprintRows(sprint: Sprint, tasks: Map<string, Task>) {
  return sprint.items.flatMap((item) => {
    const task = tasks.get(item.taskId);
    return task
      ? [
          {
            task,
            optional: item.optional,
            title: item.titleAtEnd ?? task.title,
            stage: item.stageAtEnd ?? task.stage,
            columnAtEnd: item.columnAtEnd,
          },
        ]
      : [];
  });
}

export function progress(rows: ReturnType<typeof sprintRows>) {
  const essential = rows.filter((row) => !row.optional);
  const done = essential.filter((row) => row.stage === "done").length;
  return { done, total: essential.length };
}

// Only work left open at the last close and still open today can carry forward.
export function carryOver(project: Project) {
  const last = project.sprints.find((sprint) => sprint.endedAt !== null);
  if (!last) return [];
  return sprintRows(last, new Map(project.tasks.map((task) => [task.id, task]))).filter(
    ({ task, stage }) => stage !== "done" && task.stage !== "done" && !task.archived,
  );
}
