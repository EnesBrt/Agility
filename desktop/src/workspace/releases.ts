import type { Task } from "./client";
import type { PlannedTask } from "./roadmap";

export type ReleaseCheck = { label: string; status: "pending" | "failed" | "passed" };
export type ReleaseReview = {
  date: string;
  summary: string;
  risks: string;
  checks: ReleaseCheck[];
  omitted: string[];
};
export type ShippedTask = Pick<Task, "code" | "title" | "kind"> & { taskId: string; required: boolean };
export type Shipment = { changes: ShippedTask[]; sprints: { number: number; goal: string; tasks: number }[] };
export type Release = { review: ReleaseReview | null; warnings: string[]; shipment: Shipment | null };

export function completedChanges(rows: PlannedTask[]): ShippedTask[] {
  return rows
    .filter((r) => r.task.stage === "done")
    .map(({ task, required }) => ({
      taskId: task.id,
      code: task.code,
      title: task.title,
      kind: task.kind,
      required,
    }))
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
}

const plain = (s: string) => s.replace(/[\\`*_\[\]<>]/g, "\\$&");

export function changelog(name: string, review: ReleaseReview, changes: ShippedTask[]) {
  const omitted = new Set(review.omitted);
  const lines = ["## " + plain(name) + " · " + review.date];
  if (review.summary.trim()) lines.push("", review.summary.trim());
  for (const [kind, heading] of [
    ["feature", "Features"],
    ["bug", "Fixes"],
    ["idea", "Other changes"],
  ] as const) {
    const listed = changes.filter((c) => c.kind === kind && !omitted.has(c.taskId));
    if (listed.length)
      lines.push(
        "",
        "### " + heading,
        ...listed.map((c) => "- " + plain(c.title) + " (" + plain(c.code) + ")"),
      );
  }
  return lines.join("\n");
}
