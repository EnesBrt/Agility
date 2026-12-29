import { StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { defaultColumns } from "../src/workspace/view";
import { App } from "../src/App";
import type { Home, Preview } from "../src/workspace/client";

const empty: Home = {
  appearance: "system",
  version: { session: "afc559bd-0506-4830-b66b-e59e34029805", revision: "0" },
  projects: [],
  views: [],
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
  columns: defaultColumns(),
  definition: [],
  git: { connected: false, links: [] },
  cycles: [],
  trackingSince: 1,
  retrospectives: [],
  journal: [],
  versions: [],
  sprints: [],
  openCount: 0,
  tasks: [],
  resumeId: null,
};
const populated = { ...empty, projects: [project], version: { ...empty.version, revision: "1" } };
const preview: Preview = {
  token: "4d2476f9-948b-4196-b3ce-381e1e905af4",
  capturedAt: 1_798_372_800_000,
  firstProject: "Agility",
  projects: 1,
  tasks: 0,
  archivedProjects: 0,
  archivedTasks: 0,
  sprints: 0,
  endedSprints: 0,
  workSessions: 0,
  reviews: 0,
  reviewDrafts: 0,
  versions: 0,
  shipped: 0,
  journalEntries: 0,
  gitLinks: 0,
  retrospectives: 0,
  retrospectiveDrafts: 0,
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

test("the starter list is optional, editable and rejects duplicate lines before saving", async () => {
  const writes: unknown[] = [];
  const user = mount((cmd, payload) => {
    if (cmd === "load_home") return empty;
    writes.push(payload);
    return populated;
  });
  await user.click(await screen.findByRole("button", { name: "Create project" }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByLabelText("Project name"), "Agility");
  const field = dialog.getByLabelText(/Definition of Done/);
  expect(field).toHaveValue("");
  await user.click(dialog.getByText("Use starter checks"));
  expect(field).toHaveFocus();
  expect(field).toHaveValue("Run the tests\nTry the change manually\nReview the diff");
  await user.clear(field);
  await user.type(field, "Check labels{Enter} Check labels ");
  await user.click(dialog.getByRole("button", { name: "Create project" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("different name");
  expect(field).toHaveFocus();
  expect(writes).toHaveLength(0);
  await user.clear(field);
  await user.type(field, "  Review  {Enter}{Enter} Test ");
  await user.click(dialog.getByRole("button", { name: "Create project" }));
  expect(writes).toMatchObject([{ project: { name: "Agility", definition: ["Review", "Test"] } }]);
});

test("clearing an existing definition sends an explicit empty list", async () => {
  const handler = vi.fn((cmd: string) =>
    cmd === "load_home"
      ? { ...populated, projects: [{ ...project, definition: ["Check labels"] }] }
      : populated,
  );
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(screen.getByRole("button", { name: "Edit Agility" }));
  const field = await screen.findByLabelText(/Definition of Done/);
  expect(field).toHaveValue("Check labels");
  await user.clear(field);
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(handler).toHaveBeenLastCalledWith(
    "save_project",
    expect.objectContaining({
      project: { id: project.id, name: project.name, goal: project.goal, definition: [] },
    }),
  );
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
  expect(screen.getByRole("button", { name: "Open AG Agility Ship the app 0 open tasks" })).toBeVisible();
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

test.each([
  ["Create backup", "create_backup"],
  ["Restore backup", "preview_restore"],
])("canceling %s returns focus so Enter can reopen the picker", async (label, command) => {
  let cancel!: () => void;
  const picker = vi.fn(
    () =>
      new Promise<null>((resolve) => {
        cancel = () => resolve(null);
      }),
  );
  const user = mount((cmd) => {
    if (cmd === "load_home") return populated;
    if (cmd === command) return picker();
    throw Error(cmd);
  });
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  const trigger = screen.getByRole("button", { name: label });
  trigger.focus();
  for (const attempt of [1, 2]) {
    await user.keyboard("{Enter}");
    expect(picker).toHaveBeenCalledTimes(attempt);
    expect(trigger.closest("[inert]")).not.toBeNull();
    // jsdom doesn't blur controls when the webview becomes inert.
    trigger.blur();
    cancel();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger.closest("[inert]")).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }
});

test.each([
  ["backupExists", "already exists"],
  ["backupLocation", "outside Agility’s app data folder"],
] as const)("retry after %s returns to the original backup button", async (reason, message) => {
  const save = vi.fn().mockRejectedValueOnce(reason).mockResolvedValue("checks.agility");
  const user = mount((cmd) => {
    if (cmd === "load_home") return populated;
    if (cmd === "create_backup") return save();
    throw Error(cmd);
  });
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  const trigger = screen.getByRole("button", { name: "Create backup" });
  trigger.focus();
  await user.keyboard("{Enter}");
  const error = await screen.findByRole("alert");
  expect(error).toHaveTextContent(message);
  within(error).getByRole("button", { name: "Retry" }).focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Backup saved to checks.agility")).toBeVisible();
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(save).toHaveBeenCalledTimes(2);
});

test.each(["welcome", "missing workspace", "settings"])(
  "a restore preview from %s focuses Cancel, then returns to Restore backup",
  async (start) => {
    let select!: (file: Preview) => void;
    const file = new Promise<Preview>((resolve) => {
      select = resolve;
    });
    const handler = vi.fn((cmd: string) => {
      if (cmd === "load_home") {
        if (start === "missing workspace") throw "missingWorkspace";
        return start === "settings" ? populated : empty;
      }
      if (cmd === "preview_restore") return file;
      if (cmd === "cancel_restore") return;
      throw Error(cmd);
    });
    const user = mount(handler);
    if (start === "settings") await user.click(await screen.findByRole("button", { name: "Settings" }));
    const trigger = await screen.findByRole("button", { name: "Restore backup" });
    trigger.focus();
    await user.keyboard("{Enter}");
    trigger.blur();
    // A native webview cannot focus the background until the modal releases it.
    const focus = trigger.focus.bind(trigger);
    vi.spyOn(trigger, "focus").mockImplementation(() => {
      if (!trigger.closest('[inert], [aria-hidden="true"]')) focus();
    });
    select(preview);
    const dialog = within(await screen.findByRole("dialog"));
    await waitFor(() => expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(handler).toHaveBeenLastCalledWith("cancel_restore", { token: preview.token });
    expect(handler.mock.calls.some(([cmd]) => cmd === "apply_restore")).toBe(false);
  },
);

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
  const comparison = within(await screen.findByRole("dialog")).getByRole("table");
  expect(comparison).toHaveTextContent("Current");
  expect(comparison).toHaveTextContent("Backup");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(handler).toHaveBeenLastCalledWith("cancel_restore", { token: preview.token });
  await user.click(await screen.findByRole("button", { name: "Restore backup" }));
  await user.click(await screen.findByRole("button", { name: "Replace workspace" }));
  expect(handler).toHaveBeenLastCalledWith("apply_restore", { token: preview.token });
  expect(await screen.findByRole("heading", { name: "Agility" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("button", { name: /Recover previous/ })).toBeVisible();
});

test("restore compares archived history, saved drafts and shipped work before disconnecting Git", async () => {
  const archived = {
    ...project,
    git: { connected: true, links: [] },
    id: "other",
    journal: [{ id: "entry", title: "Plan", category: "decision", body: "Pause" }],
    versions: [{ release: { shipment: {} } }],
    retrospectives: [{ completedAt: null }],
  };
  const handler = vi.fn((cmd: string) => {
    if (cmd === "load_home") return { ...empty, archivedProjects: [archived] };
    if (cmd === "preview_restore")
      return {
        ...preview,
        versions: 4,
        shipped: 2,
        journalEntries: 8,
        retrospectives: 3,
        retrospectiveDrafts: 1,
      };
    if (cmd === "cancel_restore") return;
    throw Error(cmd);
  });
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Restore backup" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText(/Reconnect them in Journal/)).toBeVisible();
  await user.click(dialog.getByText(/Compare versions/));
  const table = within(dialog.getByRole("table", { name: "Project history comparison" }));
  expect(table.getByRole("cell", { name: "1 total, 1 shipped" })).toBeVisible();
  expect(table.getByRole("cell", { name: "4 total, 2 shipped" })).toBeVisible();
  expect(table.getByRole("cell", { name: "8" })).toBeVisible();
  expect(table.getByRole("cell", { name: "3 total, 1 draft" })).toBeVisible();
  expect(table.getByRole("cell", { name: "1 total, 1 draft" })).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(handler).toHaveBeenLastCalledWith("cancel_restore", { token: preview.token });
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

const copies = [
  { id: "32b88200-9dfe-491d-a8e6-ba990da42fd9", createdAt: preview.capturedAt + 1500 },
  { id: "74f0640e-84cd-4d1c-8938-26eae44fa28b", createdAt: preview.capturedAt },
];

test("a bad recent copy does not block earlier history, and going back releases the staged preview", async () => {
  const handler = vi.fn((cmd: string, payload: unknown) => {
    if (cmd === "load_home") return { ...populated, hasRecovery: true };
    if (cmd === "list_recovery") return copies;
    if (cmd === "preview_restore") {
      if ((payload as { recoveryId: string }).recoveryId === copies[0]!.id) throw "invalidBackup";
      return {
        ...preview,
        projects: 2,
        archivedProjects: 1,
        tasks: 4,
        archivedTasks: 2,
        sprints: 3,
        endedSprints: 1,
        workSessions: 8,
        reviews: 2,
        reviewDrafts: 1,
        firstProject: "Bookmarks",
      };
    }
    if (cmd === "cancel_restore") return;
    throw Error(cmd);
  });
  const user = mount(handler);
  await screen.findByRole("heading", { name: "Agility" });
  await user.keyboard("{Control>},{/Control}");
  await user.click(await screen.findByRole("button", { name: /Recover previous/ }));
  await user.click(await screen.findByRole("button", { name: /Most recent/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be verified");
  const older = screen.getByRole("button", { name: /Copy 1/ });
  older.focus();
  await user.keyboard("{Enter}");
  const dialog = within(await screen.findByRole("dialog", { name: "Replace workspace?" }));
  expect(dialog.getByRole("table")).toHaveTextContent("1 archived");
  expect(dialog.getByRole("table")).toHaveTextContent("2 archived");
  expect(dialog.getByRole("columnheader", { name: "Sprints" })).toBeVisible();
  expect(dialog.getByRole("columnheader", { name: "Sessions" })).toBeVisible();
  expect(dialog.getByRole("columnheader", { name: "Reviews" })).toBeVisible();
  expect(dialog.getByRole("cell", { name: "2 total, 1 draft" })).toBeVisible();
  expect(dialog.getByRole("cell", { name: "0 total, 0 drafts" })).toBeVisible();
  expect(dialog.getByRole("cell", { name: "8" })).toBeVisible();
  expect(dialog.getByRole("cell", { name: "2 total, 1 archived" })).toBeVisible();
  expect(dialog.getByRole("cell", { name: "4 total, 2 archived" })).toBeVisible();
  expect(dialog.getByRole("cell", { name: "3 total, 1 ended" })).toBeVisible();
  expect(dialog.getByText("Bookmarks")).toBeVisible();
  expect(handler).toHaveBeenLastCalledWith("preview_restore", {
    current: populated.version,
    recoveryId: copies[1]!.id,
  });
  await user.click(dialog.getByRole("button", { name: "Back to copies" }));
  expect(handler).toHaveBeenLastCalledWith("cancel_restore", { token: preview.token });
  expect(await screen.findByRole("dialog", { name: "Recovery history" })).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: /Recover previous/ })).toHaveFocus());
  expect(handler.mock.calls.filter(([name]) => name === "apply_restore")).toHaveLength(0);
});

test("a missing workspace can be recreated from a local copy without a file picker", async () => {
  const handler = vi.fn((cmd: string) => {
    if (cmd === "load_home") throw "missingWorkspace";
    if (cmd === "list_recovery") return copies;
    if (cmd === "preview_restore") return preview;
    if (cmd === "apply_restore") return populated;
    throw Error(cmd);
  });
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Recovery history" }));
  await user.click(await screen.findByRole("button", { name: /Most recent/ }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("recreate the missing workspace");
  expect(handler).toHaveBeenLastCalledWith("preview_restore", { current: null, recoveryId: copies[0]!.id });
  await user.click(screen.getByRole("button", { name: "Recover workspace" }));
  expect(await screen.findByRole("heading", { name: "Agility" })).toBeVisible();
});

test("an empty backup warns before replacement, and an uncertain result checks Home without replaying restore", async () => {
  let restored = false;
  const handler = vi.fn((cmd: string) => {
    if (cmd === "load_home") return restored ? empty : populated;
    if (cmd === "preview_restore") return { ...preview, projects: 0, firstProject: null };
    if (cmd === "apply_restore") {
      restored = true;
      throw "restoreUnconfirmed";
    }
    throw Error(cmd);
  });
  const user = mount(handler);
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Restore backup" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("This backup is empty");
  await user.click(screen.getByRole("button", { name: "Replace workspace" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("may have been restored");
  expect(screen.queryByRole("button", { name: "Replace workspace" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "Start your first project" })).toBeVisible();
  expect(handler.mock.calls.filter(([cmd]) => cmd === "apply_restore")).toHaveLength(1);
});
