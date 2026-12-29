import { Channel, invoke } from "@tauri-apps/api/core";

import type { GitLink, ProjectGit, RepositoryView } from "./git";
import type { Retrospective, RetroAction } from "./retrospectives";
import type { JournalAction, JournalEntry } from "./journal";
import type { ProductVersion, RoadmapAction } from "./roadmap";

export type Appearance = "system" | "light" | "dark";

export const stages = ["backlog", "ready", "in_progress", "testing", "done"] as const;
export type Stage = (typeof stages)[number];
export type BoardColumn = { id: string; stage: Stage; name: string; limit: number | null };
export const kinds = ["idea", "feature", "bug"] as const;
export const priorities = ["low", "normal", "high"] as const;

export const sortNames = {
  board: "Board order",
  priority: "Highest priority",
  title: "Title A–Z",
  newest: "Newest first",
  recent: "Last worked on",
};
export interface Filters {
  availability: "blocked" | "available" | null;
  query: string;
  projectId: string | null;
  status: Stage | "all" | "open" | "archived" | "planned";
  kind: Details["kind"] | null;
  priority: Details["priority"] | null;
  label: string | null;
  sort: keyof typeof sortNames;
}
export interface SavedView {
  id: string;
  name: string;
  filters: Filters;
}
export const levelNames = { task: "Task", epic: "Epic", story: "User story", subtask: "Subtask" };
export type Level = keyof typeof levelNames;
export interface Plan {
  level: Level;
  parentId: string | null;
  estimateMinutes: number | null;
  criteria: { description: string; met: boolean }[];
}

export interface Details {
  plan?: Plan;
  labels?: string[];
  title: string;
  description: string;
  kind: (typeof kinds)[number];
  priority: (typeof priorities)[number];
}

export interface Fields {
  lastResult: string;
  nextAction: string;
  reference: string;
}
export type Note = Fields & { at: number };

export interface TaskCheck {
  id: string;
  label: string;
  status: "pending" | "passed" | "skipped";
  fromProject: boolean;
}

export interface Links {
  dependsOn: string[];
  reason: string;
  unblock: string;
}
export interface Task extends Details {
  columnId: string | null;
  links: Links;
  plan: Plan;
  labels: string[];
  createdAt: number;
  id: string;
  code: string;
  stage: Stage;
  archived: boolean;
  lastActiveAt: number | null;
  pausedAt: number | null;
  note: Note | null;
  draft: Note | null;
  checksStarted: boolean;
  checks: TaskCheck[];
}

export type TaskAction =
  | { type: "retro"; projectId: string; action: RetroAction }
  | { type: "gitLink"; projectId: string; link: GitLink; linked: boolean }
  | { type: "journal"; projectId: string; action: JournalAction }
  | { type: "roadmap"; projectId: string; action: RoadmapAction }
  | { type: "configureBoard"; projectId: string; columns: BoardColumn[]; proceedLimit?: boolean }
  | { type: "setCriterion"; id: string; index: number; met: boolean }
  | { type: "saveView"; id?: string; name: string; filters: Filters }
  | { type: "removeView"; id: string }
  | { type: "add"; projectId: string; details: Details; proceedLimit?: boolean }
  | { type: "edit"; id: string; details: Details }
  | { type: "archive"; id: string; archived: boolean; proceedLimit?: boolean }
  | { type: "discardDraft"; id: string }
  | { type: "setLinks"; id: string; links: Links }
  | {
      type: "move";
      columnId?: string;
      proceedLimit?: boolean;
      id: string;
      proceedBlocked?: boolean;
      stage: Stage;
      before?: string;
      confirmFocus?: string;
      skipPending?: boolean;
    }
  | { type: "saveCheck"; id: string; checkId?: string; label: string }
  | { type: "removeCheck"; id: string; checkId: string }
  | { type: "setCheck"; id: string; checkId: string; status: TaskCheck["status"] }
  | { type: "applyDefinition"; id: string }
  | { type: "resume"; id: string; confirmFocus?: string; proceedBlocked?: boolean };

export interface Edit {
  id: string;
  token: string;
  sequence: number;
}

export type NoteChange = { type: "keep" } | { type: "clear" } | { type: "replace"; fields: Fields };
export type Finish =
  { type: "leave" } | { type: "discard" } | { type: "save"; note: NoteChange; pause: boolean };

export type Review = { type: "sessions"; count: number } | { type: "date"; date: string } | { type: "goal" };
export type GoalOutcome = "met" | "partial" | "unmet" | "changed";
export type Assessment = { outcome: GoalOutcome | null; result: string; improvement: string };
export type Selection = { taskId: string; optional: boolean };
export type WorkSession = { id: string; loggedAt: number; note: string };

export interface Sprint {
  id: string;
  number: number;
  goal: string;
  review: Review;
  startedAt: number | null;
  endedAt: number | null;
  sessions: WorkSession[];
  assessment: Assessment | null;
  items: (Selection & { titleAtEnd: string | null; stageAtEnd: Stage | null; columnAtEnd?: string | null })[];
}

export type SprintAction =
  | {
      type: "save";
      projectId: string;
      id?: string;
      goal: string;
      review: Review;
      items: Selection[];
      start: boolean;
    }
  | { type: "discard"; projectId: string; id: string }
  | { type: "logSession"; projectId: string; id: string; note: string }
  | { type: "removeSession"; projectId: string; id: string; sessionId: string }
  | { type: "review"; projectId: string; id: string; assessment: Assessment; end: boolean };

export type TaskCycle = { taskId: string; startedAt: number | null; completedAt: number | null };
export interface Project {
  retrospectives: Retrospective[];
  cycles: TaskCycle[];
  trackingSince: number;
  columns: BoardColumn[];
  id: string;
  code: string;
  name: string;
  goal: string;
  definition: string[];
  git: ProjectGit;
  journal: JournalEntry[];
  versions: ProductVersion[];
  sprints: Sprint[];
  openCount: number;
  resumeId: string | null;
  tasks: Task[];
}

export interface Version {
  session: string;
  revision: string;
}

export interface Home {
  views: SavedView[];
  version: Version;
  appearance: Appearance;
  projects: Project[];
  archivedProjects: Project[];
  resumeId: string | null;
  focusId: string | null;
  hasRecovery: boolean;
}

export interface RecoveryCopy {
  id: string;
  createdAt: number;
}

export interface Preview {
  token: string;
  capturedAt: number;
  firstProject: string | null;
  projects: number;
  tasks: number;
  archivedProjects: number;
  archivedTasks: number;
  sprints: number;
  endedSprints: number;
  workSessions: number;
  reviews: number;
  reviewDrafts: number;
  versions: number;
  shipped: number;
  journalEntries: number;
  gitLinks: number;
  retrospectives: number;
  retrospectiveDrafts: number;
}

export type ProjectInput = Pick<Project, "name" | "goal"> & { id?: string; definition?: string[] };
export type Change = { version: Version; operationId: string };

export const workspace = {
  load: () => invoke<Home>("load_home"),
  chooseRepository: (change: Change, projectId: string, disconnect: boolean) =>
    invoke<Home | null>("choose_repository", { change, projectId, disconnect }),
  readRepository: (projectId: string, branch: string | null, taskId: string | null) =>
    invoke<RepositoryView>("read_repository", { projectId, branch, taskId }),
  save: (change: Change, project: ProjectInput) => invoke<Home>("save_project", { change, project }),
  open: (change: Change, id: string) => invoke<Home>("open_project", { change, id }),
  archiveProject: (change: Change, id: string, archived: boolean) =>
    invoke<Home>("set_project_archived", { change, id, archived }),
  task: (change: Change, action: TaskAction) => invoke<Home>("task_action", { change, action }),
  sprint: (change: Change, action: SprintAction) => invoke<Home>("sprint_action", { change, action }),
  beginNote: (version: Version, id: string, close: () => void) => {
    const onClose = new Channel<null>();
    onClose.onmessage = close;
    return invoke<string>("begin_note_edit", { version, id, onClose });
  },
  draft: (change: Change, edit: Edit, fields: Fields) =>
    invoke<Version>("save_draft", { change, edit, fields }),
  finish: (change: Change, edit: Edit, finish: Finish) =>
    invoke<Home>("finish_note", { change, edit, finish }),
  appearance: (appearance: Appearance) => invoke<Home>("set_appearance", { appearance }),
  backup: () => invoke<string | null>("create_backup"),
  recovery: () => invoke<RecoveryCopy[]>("list_recovery"),
  preview: (current: Version | null, recoveryId?: string) =>
    invoke<Preview | null>("preview_restore", { current, recoveryId: recoveryId ?? null }),
  cancel: (token: string) => invoke<void>("cancel_restore", { token }),
  restore: (token: string) => invoke<Home>("apply_restore", { token }),
};

const messages: Record<string, string> = {
  invalidProject: "Enter a project name on a single line.",
  invalidSprintGoal: "Give the sprint a goal on one line.",
  invalidReview: "Choose Goal only, a valid date or a target of 1 to 999 sessions.",
  missingOutcome: "Choose a goal outcome before ending the sprint.",
  invalidAssessment: "Check the outcome and review notes, then try again.",
  invalidScope:
    "Choose open tasks from this project and keep completed sprint tasks in their original groups.",
  missingEssential: "Choose at least one essential task before starting a sprint.",
  sprintChanged: "The current sprint changed. Reopen the sprint to see the latest plan.",
  invalidSessionNote: "Remove unsupported characters from the session note and try again.",
  invalidDependency: "Choose a different task from this project.",
  dependencyCycle: "That link would create a circular dependency. Choose another task.",
  invalidBlocker: "Describe the blocker on one line or clear both blocker fields.",
  blockedTask: "Review the blocker before continuing.",
  invalidParent: "Choose a compatible parent in this project. A subtask needs a task or a user story.",
  hasChildren: "Move the linked items to a compatible parent before changing this level.",
  invalidEstimate: "Enter a whole number of minutes greater than zero or leave it blank.",
  invalidCriteria: "Enter a different acceptance criterion on each line.",
  invalidLabels: "Separate labels with commas and use each name once.",
  invalidRelease: "Check the release date, names and selected changes.",
  releaseNotReady: "Finish all required tasks and pass every release check first.",
  releaseRisk: "Review and accept the outstanding risks before recording this release.",
  gitUnavailable: "Git is unavailable. Check that Git is installed and try again.",
  invalidRepository: "Couldn’t read the repository. Choose the root folder of a local Git working tree.",
  missingBranch: "This branch is no longer available. Return to the current branch or choose a folder.",
  invalidGitLink: "Choose a local branch or a commit from the repository.",
  invalidReflection:
    "Review the last improvement, record what worked or got in the way and choose one next change.",
  invalidJournal: "Enter a journal title and choose a task in this project.",
  invalidVersion: "Use a version name, a valid target date and distinct goals and milestones.",
  duplicateVersion: "A version already has this name in this project.",
  versionConflict: "That task is already scheduled. Move it from its current version.",
  invalidView: "Check the view name and filters, then try again.",
  duplicateView: "This view name is in use. Choose a different name.",
  invalidTask: "Check that the task has a title and belongs to an active project.",
  invalidCheck: "Check that each item has a name on one line and that the task is still open.",
  duplicateCheck: "This check is already on the list. Give it a different name.",
  pendingChecks: "Review the remaining checks before marking this task done.",
  upgradeFailed:
    "Agility couldn’t upgrade the workspace. Check available space and folder permissions, then try again.",
  wipLimit: "This column would exceed its limit. Check the board and try again.",
  invalidWorkflow: "Use different column names, keep each original stage and enter positive whole limits.",
  invalidMove: "That position is no longer available. Choose another position.",
  invalidNote: "Add some text, or choose Clear note to remove the saved note.",
  expiredEditor: "This editor is out of date. Copy your changes before reopening the note.",
  staleWorkspace: "Your workspace changed. Reload it before trying again.",
  busy: "Your workspace is in use. Close any other copy of Agility and try again.",
  storage: "Agility couldn’t access the file. Check the folder permissions and available space.",
  full: "Your disk is full. Free some space and try again.",
  missingWorkspace:
    "The local workspace file is missing. Put it back in the Agility data folder, then try again.",
  invalidWorkspace:
    "This workspace could not be verified. Keep the original file and recover a known good copy.",
  newerVersion: "This file needs a newer version of Agility. Update the app before opening it.",
  invalidBackup: "This backup couldn’t be verified. Choose a complete Agility backup up to 512 MB.",
  backupExists: "A file with that name already exists. Choose a new name to keep both copies.",
  backupExtension: "Use a filename ending in .agility so you can find it when restoring.",
  backupLocation: "Choose a private folder outside Agility’s app data folder for this backup.",
  restoreUnconfirmed:
    "The workspace may have been restored. Reopen it to check your projects before trying again.",
  pendingDraft: "Save or discard unfinished notes before transferring the workspace.",
  unavailable: "The workspace is unavailable. Close and reopen Agility.",
};

export function messageFor(error: unknown): string {
  if (typeof error === "string" && Object.hasOwn(messages, error)) return messages[error]!;
  return "Agility didn’t receive a reply. Try again to check the saved state.";
}
