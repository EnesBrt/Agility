import { StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { App } from "../src/App";
import type { Home, Preview } from "../src/workspace/client";

const empty: Home = {
  appearance: "system",
  version: { session: "afc559bd-0506-4830-b66b-e59e34029805", revision: "0" },
  projects: [],
  archivedProjects: [],
  resumeId: null,
  focusId: null,
  hasRecovery: false,
};
const project = {
  id: "2c6e864c-b834-4509-94e5-38c24abf0453",
  code: "AG",
  name: "Agility",
  goal: "Ship the app",
  openCount: 0,
  tasks: [],
  resumeId: null,
};
const populated = { ...empty, projects: [project], version: { ...empty.version, revision: "1" } };
const preview: Preview = {
  token: "4d2476f9-948b-4196-b3ce-381e1e905af4",
  capturedAt: 1_798_372_800_000,
  projects: 1,
  tasks: 0,
  archivedProjects: 0,
  archivedTasks: 0,
};

function mount(handler: Parameters<typeof mockIPC>[0]) {
  const user = userEvent.setup();
  mockIPC(handler);
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return user;
}

test("an empty workspace loads once and never offers a fictional task", async () => {
  const handler = vi.fn((_command: string) => empty);
  mount(handler);
  expect(await screen.findByRole("heading", { name: "Start your first project" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Restore backup" })).toBeVisible();
  expect(screen.queryByText("Resume task")).not.toBeInTheDocument();
  expect(handler).toHaveBeenCalledTimes(1);
  expect(handler.mock.calls[0]?.[0]).toBe("load_home");
});

test("keyboard capture rejects whitespace and keeps the same operation on a retry", async () => {
  const writes: unknown[] = [];
  const user = mount((cmd, payload) => {
    if (cmd === "load_home") return empty;
    if (cmd !== "save_project") throw Error(cmd);
    writes.push(payload);
    if (writes.length === 1) throw "busy";
    return populated;
  });
  await screen.findByRole("heading");
  await user.keyboard("{Control>}n{/Control}");
  const dialog = within(await screen.findByRole("dialog"));
  const field = dialog.getByLabelText("Project name");
  await user.type(field, "    {Enter}");
  expect(dialog.getByRole("alert")).toHaveTextContent("Enter a project name");
  expect(writes).toHaveLength(0);
  await user.type(field, "Agility");
  await user.type(dialog.getByLabelText(/Goal/), "Ship the app");
  await user.click(dialog.getByRole("button", { name: "Create project" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("workspace is in use");
  expect(field).toHaveValue("    Agility");
  await user.click(dialog.getByRole("button", { name: "Create project" }));
  expect(await screen.findByRole("heading", { name: "Agility" })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0]).toMatchObject({
    change: { version: empty.version, operationId: expect.any(String) },
    project: { name: "Agility", goal: "Ship the app" },
  });
});

test("a failed launch is explicit and can be retried", async () => {
  let attempts = 0;
  const user = mount(() => {
    if (++attempts === 1) throw "missingWorkspace";
    return populated;
  });
  expect(await screen.findByRole("heading")).toHaveTextContent("missing");
  expect(screen.getByRole("button", { name: "Restore backup" })).toBeVisible();
  expect(screen.queryByText("Create project")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "Agility" })).toBeVisible();
});

test("canceling an edit keeps the original project and sends no mutation", async () => {
  const handler = vi.fn(() => populated);
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(screen.getByRole("button", { name: "Edit Agility" }));
  const field = await screen.findByLabelText("Project name");
  await user.type(field, " renamed");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Open Agility" })).toBeVisible();
  expect(handler).toHaveBeenCalledTimes(1);
});

test("appearance is committed before the theme changes and canceled backups are quiet", async () => {
  const handler = vi.fn((cmd: string, payload: unknown) => {
    if (cmd === "load_home") return empty;
    if (cmd === "create_backup") return null;
    if (cmd === "set_appearance" && JSON.stringify(payload) === '{"appearance":"dark"}')
      return { ...empty, appearance: "dark" };
    throw Error(cmd);
  });
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Dark" }));
  await waitFor(() => expect(document.documentElement).toHaveAttribute("data-theme", "dark"));
  expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Create backup" }));
  expect(screen.queryByText(/Backup saved/)).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("restore requires confirmation bound to a verified preview and supports cancellation", async () => {
  const handler = vi.fn((cmd: string) => {
    switch (cmd) {
      case "load_home":
        return empty;
      case "preview_restore":
        return preview;
      case "cancel_restore":
        return;
      case "apply_restore":
        return { ...populated, hasRecovery: true };
      default:
        throw Error(cmd);
    }
  });
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Restore backup" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("Projects in backup");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(handler).toHaveBeenLastCalledWith("cancel_restore", { token: preview.token });
  await user.click(await screen.findByRole("button", { name: "Restore backup" }));
  await user.click(await screen.findByRole("button", { name: "Replace workspace" }));
  expect(handler).toHaveBeenLastCalledWith("apply_restore", { token: preview.token });
  expect(await screen.findByRole("heading", { name: "Agility" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("button", { name: /Recover previous/ })).toBeVisible();
});

test("running outside Tauri never silently substitutes a browser database", () => {
  vi.stubGlobal("isTauri", false);
  const handler = vi.fn();
  mount(handler);
  expect(screen.getByRole("heading")).toHaveTextContent("Open Agility on your desktop");
  expect(handler).not.toHaveBeenCalled();
});

test("a missing workspace can be recovered after confirming the selected copy", async () => {
  const user = mount((cmd) => {
    if (cmd === "load_home") throw "missingWorkspace";
    if (cmd === "preview_restore") return preview;
    if (cmd === "apply_restore") return populated;
    throw Error(cmd);
  });
  await user.click(await screen.findByRole("button", { name: "Restore backup" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("recreate the missing workspace");
  await user.click(screen.getByRole("button", { name: "Recover workspace" }));
  expect(await screen.findByRole("heading", { name: "Agility" })).toBeVisible();
  expect(screen.getByText("Workspace recovered.")).toBeVisible();
});
