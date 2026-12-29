import type { Project } from "./client";

export const outcomeNames = {
  helped: "Helped",
  mixed: "Mixed results",
  unhelpful: "Didn’t help",
  untested: "Haven’t tried it yet",
};
export type ExperimentOutcome = keyof typeof outcomeNames;
export interface Reflection {
  sprintId: string | null;
  outcome: ExperimentOutcome | null;
  worked: string;
  friction: string;
  improvement: string;
}
export interface Retrospective extends Reflection {
  id: string;
  completedAt: number | null;
  previous: string;
}
export type RetroAction =
  { type: "save"; id?: string; reflection: Reflection; finish: boolean } | { type: "discard"; id: string };

export function previousImprovement(project: Project) {
  const last = project.retrospectives[0];
  if (last) return last.completedAt === null ? last.previous : last.improvement;
  return (
    project.sprints.find((s) => s.endedAt !== null && s.assessment?.improvement.trim())?.assessment
      ?.improvement ?? ""
  );
}

export function periodTitle(project: Project, id: string | null) {
  const sprint = project.sprints.find((s) => s.id === id);
  return sprint ? "Sprint " + sprint.number + " · " + sprint.goal : "Project retrospective";
}
