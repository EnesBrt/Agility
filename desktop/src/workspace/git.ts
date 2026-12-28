import type { Project, Task } from "./client";

export type GitLink = { taskId: string; kind: "branch" | "commit"; reference: string };
export type ProjectGit = { connected: boolean; links: GitLink[] };
export type GitCommit = { id: string; subject: string; at: number };
export interface RepositoryView {
  folder: string;
  current: string | null;
  branch: string | null;
  branches: string[];
  commits: GitCommit[];
}

export function taskLinks(project: Project, task: Task) {
  return project.git.links.filter((l) => l.taskId === task.id);
}

export function relevantCommits(project: Project, task: Task | undefined, view: RepositoryView) {
  if (!task) return view.commits.slice(0, 3);
  const linked = taskLinks(project, task);
  const changes = new Set(linked.filter((l) => l.kind === "commit").map((l) => l.reference));
  const branch = linked.some((l) => l.kind === "branch" && l.reference === view.branch);
  const matches = (c: GitCommit) =>
    c.subject
      .toUpperCase()
      .split(/[^A-Z0-9-]+/)
      .includes(task.code.toUpperCase());
  const direct = view.commits.filter((c) => changes.has(c.id) || matches(c));
  const stamp = task.note?.at ?? task.lastActiveAt ?? task.createdAt;
  const recent = branch ? view.commits.filter((c) => !direct.includes(c) && c.at > stamp) : [];
  return [...direct, ...recent].slice(0, 3);
}
