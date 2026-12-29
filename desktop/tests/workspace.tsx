import { StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../src/App";
import type { Home, Task } from "../src/workspace/client";
import { defaultColumns, emptyFields } from "../src/workspace/view";

export const now = Date.now();
export const day = 86400000;
export const session = "afb1848b-5154-4a90-b381-52b449d1857d";
export const projectId = "28f6c6f1-ae07-4281-b2c6-926ab5cf855c";
export const search: Task = {
  id: "9e13c259-f489-4d0e-bc39-c271e9706092",
  code: "AG-1",
  title: "Search",
  createdAt: now,
  labels: [],
  columnId: null,
  links: { dependsOn: [], reason: "", unblock: "" },
  plan: { level: "task", parentId: null, estimateMinutes: null, criteria: [] },
  description: "",
  kind: "idea",
  priority: "normal",
  stage: "backlog",
  archived: false,
  lastActiveAt: null,
  pausedAt: null,
  note: null,
  draft: null,
  checksStarted: false,
  checks: [],
};
export const other: Task = {
  ...search,
  id: "d480bf93-5068-4cf9-8fa9-6d184fc68c9f",
  code: "AG-2",
  title: "Export",
};
export const third: Task = {
  ...search,
  id: "730c243d-71a1-4b46-a821-106d8bb39c02",
  code: "AG-3",
  title: "Search shortcuts",
};
export const paused: Task = {
  ...search,
  checksStarted: true,
  stage: "in_progress",
  lastActiveAt: now - 7 * day,
  pausedAt: now - day,
  note: {
    ...emptyFields,
    lastResult: "Search works",
    nextAction: "Try keyboard ordering",
    reference: "offline.rs",
    at: now - 6 * day,
  },
};
export const focused: Task = { ...paused, pausedAt: null };

export function snapshot(
  tasks: Task[],
  revision = "1",
  resumeId: string | null = null,
  focusId: string | null = null,
): Home {
  return {
    version: { session, revision },
    appearance: "light",
    hasRecovery: false,
    views: [],
    archivedProjects: [],
    projects: [
      {
        id: projectId,
        name: "Agility",
        code: "AG",
        goal: "Ship it",
        columns: defaultColumns(),
        definition: [],
        git: { connected: false, links: [] },
        cycles: [],
        trackingSince: now,
        retrospectives: [],
        journal: [],
        versions: [],
        sprints: [],
        tasks,
        resumeId,
        openCount: tasks.filter((t) => !t.archived && t.stage !== "done").length,
      },
    ],
    focusId,
    resumeId,
  };
}

export function mount(home: Home, invoke: Parameters<typeof mockIPC>[0]) {
  const user = userEvent.setup();
  mockIPC((command, payload) => (command === "load_home" ? home : invoke(command, payload)));
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return user;
}

export const button = (name: RegExp | string) => screen.getByRole("button", { name });
export const findButton = (name: RegExp | string) => screen.findByRole("button", { name });
