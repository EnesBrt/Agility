import type { Project, Task, TaskCycle } from "./client";
import { blocked } from "./dependencies";
import { progress, sprintRows, localDay } from "./sprints";

export const ranges = [7, 28, 84] as const;
export type RangeDays = (typeof ranges)[number];

export function isDebtLabel(label: string) {
  return /^(?:debt|tech(?:nical)?[-_ ]debt)$/i.test(label.trim());
}

function midnight(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

function middle(values: number[]) {
  values.sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  if (!values.length) return null;
  return values.length % 2 ? values[i]! : (values[i - 1]! + values[i]!) / 2;
}

export function cycleText(ms: number | null) {
  if (ms === null) return "—";
  if (ms < 60_000) return "<1 min";
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + "d" + (hours % 24 ? " " + (hours % 24) + "h" : "");
  return hours ? hours + "h" + (minutes % 60 ? " " + (minutes % 60) + "m" : "") : minutes + " min";
}

export function insights(project: Project, range: RangeDays, today: Date) {
  const tasks = new Map(project.tasks.map((t) => [t.id, t]));
  const width = range === 7 ? 1 : 7;
  // Build local dates independently. DST can make a day 23 or 25 hours long.
  const buckets = Array.from({ length: range / width }, (_, i) => {
    const offset = i * width + 1 - range;
    const start = midnight(today, offset),
      end = midnight(today, offset + width);
    const startDate = new Date(start).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const last = new Date(midnight(today, offset + width - 1)).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    return {
      start,
      end,
      label: startDate,
      period: width === 1 ? startDate : startDate + " – " + last,
      tracked: project.trackingSince < end,
      changes: [] as { task: Task; cycle: TaskCycle }[],
      sessions: 0,
    };
  });
  function bucket(time: number) {
    return buckets.find((b) => time >= b.start && time < b.end && time <= today.getTime());
  }
  const durations: number[] = [];
  let completions = 0;
  for (const c of project.cycles) {
    if (c.completedAt === null) continue;
    const group = bucket(c.completedAt);
    const task = tasks.get(c.taskId);
    if (!group || !task) continue;
    group.tracked = true;
    group.changes.push({ task, cycle: c });
    completions++;
    if (c.startedAt !== null && c.startedAt <= c.completedAt) durations.push(c.completedAt - c.startedAt);
  }
  const sessionDays = new Set<string>();
  let sessions = 0;
  for (const s of project.sprints) {
    for (const entry of s.sessions) {
      const group = bucket(entry.loggedAt);
      if (group) {
        group.sessions++;
        sessions++;
        sessionDays.add(localDay(new Date(entry.loggedAt)));
      }
    }
  }
  const open = project.tasks.filter((t) => !t.archived && t.stage !== "done");
  const blockers = open.filter((t) => blocked(project, t));
  const debt = open.filter((t) => t.labels.some(isDebtLabel));
  const sprints = project.sprints.map((sprint) => {
    const rows = sprintRows(sprint, tasks);
    return {
      sprint,
      ...progress(rows),
      optional: rows.filter((t) => t.optional),
      finished: rows.filter((t) => t.stage === "done").length,
    };
  });
  return {
    buckets,
    completions,
    median: middle(durations),
    measured: durations.length,
    sessions,
    sessionDays: sessionDays.size,
    blockers,
    debt,
    sprints,
  };
}
