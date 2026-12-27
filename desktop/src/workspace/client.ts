import { invoke } from "@tauri-apps/api/core";

export type Appearance = "system" | "light" | "dark";

export interface Project {
  id: string;
  code: string;
  name: string;
  goal: string;
}

export interface Version {
  session: string;
  revision: string;
}

export interface Home {
  version: Version;
  appearance: Appearance;
  projects: Project[];
  hasRecovery: boolean;
}

export interface Preview {
  token: string;
  capturedAt: number;
  projects: number;
  tasks: number;
  archivedProjects: number;
  archivedTasks: number;
}

export type ProjectInput = Omit<Project, "code" | "id"> & { id?: string };
export type Change = { version: Version; operationId: string };

export const workspace = {
  load: () => invoke<Home>("load_home"),
  save: (change: Change, project: ProjectInput) => invoke<Home>("save_project", { change, project }),
  open: (change: Change, id: string) => invoke<Home>("open_project", { change, id }),
  appearance: (appearance: Appearance) => invoke<Home>("set_appearance", { appearance }),
  backup: () => invoke<string | null>("create_backup"),
  preview: (recovery: boolean) => invoke<Preview | null>("preview_restore", { recovery }),
  cancel: (token: string) => invoke<void>("cancel_restore", { token }),
  restore: (token: string) => invoke<Home>("apply_restore", { token }),
};

const messages: Record<string, string> = {
  invalidProject: "Enter a project name on a single line.",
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
  pendingDraft: "Save or discard unfinished notes before transferring the workspace.",
  unavailable: "The workspace is unavailable. Close and reopen Agility.",
};

export function messageFor(error: unknown): string {
  if (typeof error === "string" && Object.hasOwn(messages, error)) return messages[error]!;
  return "Agility didn’t receive a reply. Try again to check the saved state.";
}
