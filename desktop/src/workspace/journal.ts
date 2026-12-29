import type { Project, Task } from "./client";
import { outcomeNames as experimentNames, periodTitle } from "./retrospectives";
import { fold } from "./search";
import { outcomeLabels } from "./sprints";

export const journalKinds = {
  decision: "Decision",
  problem: "Problem",
  solution: "Solution",
  lesson: "Lesson",
};
export const sourceKinds = {
  ...journalKinds,
  session: "Session note",
  resume: "Task note",
  retro: "Retrospective",
  review: "Sprint review",
  release: "Release",
};
export type Category = keyof typeof journalKinds;
export type Source = keyof typeof sourceKinds;
export interface EntryInput {
  category: Category;
  title: string;
  body: string;
  taskId: string | null;
}
export interface JournalEntry extends EntryInput {
  id: string;
  createdAt: number;
  updatedAt: number;
}
export type JournalAction = { type: "save"; id?: string; entry: EntryInput } | { type: "remove"; id: string };

export interface JournalRow {
  key: string;
  category: Source;
  title: string;
  body: string;
  at: number;
  entry?: JournalEntry;
  task?: Task;
  dayOnly?: boolean;
}
const join = (...lines: (string | undefined)[]) => lines.filter(Boolean).join("\n");

// All automatic rows are projections of their source, never extra copies.
// Correcting a session or clearing a task note immediately updates the journal.
export function journalRows(project: Project) {
  const tasks = new Map(project.tasks.map((t) => [t.id, t]));
  const rows: JournalRow[] = project.journal.map((entry) => ({
    key: "entry-" + entry.id,
    entry,
    at: entry.createdAt,
    category: entry.category,
    title: entry.title,
    body: entry.body,
    task: entry.taskId ? tasks.get(entry.taskId) : undefined,
  }));
  for (const task of project.tasks) {
    if (!task.note) continue;
    const { lastResult, nextAction, reference, at } = task.note;
    rows.push({
      key: "task-" + task.id,
      task,
      category: "resume",
      at,
      title: task.title,
      body: join(lastResult, nextAction && "Next · " + nextAction, reference && "Reference · " + reference),
    });
  }
  for (const sprint of project.sprints) {
    const title = "Sprint " + sprint.number + " · " + sprint.goal;
    for (const session of sprint.sessions) {
      if (session.note.trim())
        rows.push({
          key: "session-" + session.id,
          category: "session",
          at: session.loggedAt,
          title,
          body: session.note,
        });
    }
    const review = sprint.assessment;
    if (sprint.endedAt !== null && review) {
      rows.push({
        key: "sprint-" + sprint.id,
        category: "review",
        at: sprint.endedAt,
        title,
        body: join(
          review.outcome ? outcomeLabels[review.outcome] : undefined,
          review.result,
          review.improvement && "Next time · " + review.improvement,
        ),
      });
    }
  }
  for (const r of project.retrospectives) {
    if (r.completedAt === null) continue;
    rows.push({
      key: "retro-" + r.id,
      category: "retro",
      at: r.completedAt,
      title: periodTitle(project, r.sprintId),
      body: join(
        r.outcome ? experimentNames[r.outcome] + " · " + r.previous : "",
        r.worked && "Worked · " + r.worked,
        r.friction && "Friction · " + r.friction,
        "Next improvement · " + r.improvement,
      ),
    });
  }
  for (const version of project.versions) {
    const { review, shipment, warnings } = version.release;
    if (!review || !shipment) continue;
    rows.push({
      key: "release-" + version.id,
      category: "release",
      title: version.name,
      at: new Date(review.date + "T12:00:00").getTime(),
      dayOnly: true,
      body: join(
        review.summary,
        ...shipment.changes.map((c) => c.code + " · " + c.title),
        review.risks,
        ...warnings,
      ),
    });
  }
  return rows.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
}

export function filterJournal(rows: JournalRow[], query: string, category: Source | "all") {
  const words = fold(query.trim()).split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (category !== "all" && row.category !== category) return false;
    if (!words.length) return true;
    const text = fold(
      [sourceKinds[row.category], row.title, row.body, row.task?.code, row.task?.title].join(" "),
    );
    return words.every((w) => text.includes(w));
  });
}
