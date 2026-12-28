import type { Release, ReleaseReview } from "./releases";
import type { Project, Task } from "./client";

export type Milestone = { name: string; done: boolean };
export type VersionTask = { taskId: string; required: boolean };
export interface ReleasePlan {
  name: string;
  goals: string[];
  milestones: Milestone[];
  target: string | null;
  scope: VersionTask[];
}
export interface ProductVersion extends ReleasePlan {
  release: Release;
  id: string;
}

export type RoadmapAction =
  | { type: "review"; id: string; review: ReleaseReview; ship: boolean; acknowledge: boolean }
  | { type: "save"; id?: string; plan: ReleasePlan }
  | { type: "move"; id: string; taskId: string; destination: string | null }
  | { type: "remove"; id: string };

export type PlannedTask = { task: Task; required: boolean };

export function versionRows(project: Project, version: ProductVersion): PlannedTask[] {
  const required = new Map(version.scope.map((s) => [s.taskId, s.required]));
  return project.tasks
    .filter((t) => required.has(t.id))
    .map((task) => ({ task, required: required.get(task.id)! }))
    .sort((a, b) => Number(b.required) - Number(a.required));
}

export function sprintCoverage(project: Project, version: ProductVersion) {
  const ids = new Set(version.scope.map((t) => t.taskId));
  return project.sprints
    .flatMap((s) => {
      const items = s.items.filter((item) => ids.has(item.taskId));
      return items.length ? [{ sprint: s, count: items.length }] : [];
    })
    .sort((a, b) => a.sprint.number - b.sprint.number);
}

export function formatDay(day: string) {
  // A target is a calendar date, independent of UTC offsets.
  return new Date(day + "T12:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
