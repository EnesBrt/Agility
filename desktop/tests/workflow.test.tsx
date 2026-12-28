import { StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { App } from "../src/App";
import { NoteSession } from "../src/workspace/notes";
import type { Home, Task } from "../src/workspace/client";
import { emptyFields, age, stageNames } from "../src/workspace/view";

const now = Date.now();
const day = 86400000;
const session = "afb1848b-5154-4a90-b381-52b449d1857d";
const projectId = "28f6c6f1-ae07-4281-b2c6-926ab5cf855c";
const search: Task = {
  id: "9e13c259-f489-4d0e-bc39-c271e9706092",
  code: "AG-1",
  title: "Search",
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
const other: Task = { ...search, id: "d480bf93-5068-4cf9-8fa9-6d184fc68c9f", code: "AG-2", title: "Export" };
const third: Task = {
  ...search,
  id: "730c243d-71a1-4b46-a821-106d8bb39c02",
  code: "AG-3",
  title: "Search shortcuts",
};
const paused: Task = {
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
const focused: Task = { ...paused, pausedAt: null };

function snapshot(
  tasks: Task[],
  revision = "1",
  resumeId: string | null = null,
  focusId: string | null = null,
): Home {
  return {
    version: { session, revision },
    appearance: "light",
    hasRecovery: false,
    archivedProjects: [],
    projects: [
      {
        id: projectId,
        name: "Agility",
        code: "AG",
        goal: "Ship it",
        definition: [],
        tasks,
        resumeId,
        openCount: tasks.filter((t) => !t.archived && t.stage !== "done").length,
      },
    ],
    focusId,
    resumeId,
  };
}

function mount(home: Home, invoke: Parameters<typeof mockIPC>[0]) {
  const user = userEvent.setup();
  mockIPC((command, payload) => (command === "load_home" ? home : invoke(command, payload)));
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return user;
}

const button = (name: RegExp | string) => screen.getByRole("button", { name });
const findButton = (name: RegExp | string) => screen.findByRole("button", { name });

test("quick capture saves only the trimmed title and default details, and canceling an edit preserves it", async () => {
  const writes = vi.fn(() => snapshot([search], "2"));
  const user = mount(snapshot([]), writes);
  await findButton("New task");
  await user.keyboard("{Control>}n{/Control}");
  const form = within(await screen.findByRole("dialog"));
  await user.type(form.getByLabelText("Title"), "  {Enter}");
  expect(form.getByRole("alert")).toHaveTextContent("Enter a task title");
  expect(writes).not.toHaveBeenCalled();
  await user.type(form.getByLabelText("Title"), "Search {Enter}");
  const card = await findButton(/AG-1, Search, Normal priority, Backlog/);
  expect(writes).toHaveBeenCalledWith(
    "task_action",
    expect.objectContaining({
      action: {
        type: "add",
        projectId,
        details: { title: "Search", description: "", kind: "idea", priority: "normal" },
      },
    }),
  );
  await user.click(card);
  await user.click(await findButton("Edit task"));
  await user.type(await screen.findByLabelText("Title"), " changed");
  await user.selectOptions(screen.getByLabelText("Priority"), "high");
  await user.click(button("Cancel"));
  expect(await findButton(/AG-1, Search, Normal priority/)).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
});

test("an unsuccessful keyboard move leaves the card intact and reuses the exact request on Retry", async () => {
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValue(snapshot([other, { ...search, stage: "ready" }], "2"));
  const user = mount(snapshot([search, other]), writes);
  await user.click(await findButton("Board"));
  button(/AG-1, Search/).focus();
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(await screen.findByRole("alert")).toHaveTextContent("disk is full");
  expect(button(/AG-1, Search, Normal priority, Backlog/)).toBeVisible();
  await user.click(button("Retry"));
  await waitFor(() => expect(button(/AG-1, Search, Normal priority, Ready/)).toHaveFocus());
  expect(screen.getByText("AG-1 · Ready · 1 of 1")).toBeVisible();
  expect(screen.getAllByRole("button", { name: /AG-1,/ })).toHaveLength(1);
  expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
  expect(writes.mock.calls[0]?.[1]).toMatchObject({
    action: { type: "move", id: search.id, stage: "ready" },
  });
  await user.click(button("Backlog"));
  const heading = screen.getByRole("heading", { name: /Ready/ });
  expect(heading.parentElement).toHaveTextContent("Search");
});

test("a filtered backlog uses the full column's anchor and completing the last match focuses the list", async () => {
  const writes = vi
    .fn()
    .mockResolvedValueOnce(snapshot([third, search, other], "2"))
    .mockResolvedValueOnce(snapshot([search, other, { ...third, stage: "done" }], "3"));
  const user = mount(snapshot([search, other, third]), writes);
  await user.click(await findButton("Backlog"));
  await user.type(screen.getByRole("searchbox"), "search");
  expect(screen.queryByText("Export")).not.toBeInTheDocument();
  button(/AG-3, Search shortcuts/).focus();
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  await waitFor(() => expect(button(/AG-3, Search shortcuts/)).toHaveFocus());
  expect(writes.mock.calls[0]?.[1]).toMatchObject({
    action: { id: third.id, stage: "backlog", before: search.id },
  });
  await user.type(screen.getByRole("searchbox"), " shortcuts");
  button(/AG-3, Search shortcuts/).focus();
  await user.keyboard("m");
  await user.selectOptions(await screen.findByLabelText("Column"), "done");
  await user.click(button("Move task"));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Backlog" })).toHaveFocus());
  expect(screen.getByText("No matching tasks")).toBeVisible();
  expect(writes.mock.calls[1]?.[1]).toMatchObject({ action: { type: "move", id: third.id, stage: "done" } });
});

test("pointer drops use the same insertion anchor as the Move form and a canceled drag does nothing", async () => {
  const a = { ...search, stage: "ready" as const };
  const writes = vi.fn(() => snapshot([{ ...other, stage: "ready" }, a], "2"));
  const user = mount(snapshot([other, a]), writes);
  await user.click(await findButton("Board"));
  const card = button(/AG-2, Export/);
  const lane = screen.getByRole("region", { name: "Ready" });
  const rect = new DOMRect(200, 0, 160, 500);
  vi.spyOn(lane, "getBoundingClientRect").mockReturnValue(rect);
  vi.spyOn(button(/AG-1, Search/), "getBoundingClientRect").mockReturnValue(new DOMRect(200, 40, 160, 100));
  const start = { clientX: 50, clientY: 80, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0 };
  const end = { ...start, clientX: 245, clientY: 55 };
  fireEvent.pointerDown(card, start);
  fireEvent.pointerMove(card, end);
  expect(lane).toHaveClass("receiving");
  fireEvent.keyDown(card, { key: "Escape" });
  fireEvent.pointerUp(card, end);
  expect(writes).not.toHaveBeenCalled();
  fireEvent.pointerDown(card, start);
  fireEvent.pointerMove(card, end);
  fireEvent.pointerUp(card, end);
  expect(await screen.findByText("AG-2 · Ready · 1 of 2")).toBeVisible();
  expect(writes).toHaveBeenCalledWith(
    "task_action",
    expect.objectContaining({ action: { type: "move", id: other.id, stage: "ready", before: a.id } }),
  );
});

test("stay cancels a cross-project switch and only explicit confirmation sends the active ID", async () => {
  const start = snapshot([other], "6", focused.id, focused.id);
  const otherProject = {
    ...start.projects[0]!,
    id: "a3c112bd-b070-42d1-adce-528b628e086a",
    name: "Books",
    code: "BO",
    resumeId: focused.id,
    tasks: [{ ...focused, code: "BO-1" }],
  };
  start.projects.push(otherProject);
  const switched = snapshot([{ ...other, stage: "in_progress" }], "7", other.id, other.id);
  switched.projects.push(otherProject);
  const writes = vi
    .fn()
    .mockRejectedValueOnce("focusConflict")
    .mockRejectedValueOnce("focusConflict")
    .mockResolvedValueOnce(switched);
  const user = mount(start, writes);
  await user.click(await findButton("Projects"));
  await user.click(button("Board"));
  await user.click(button(/AG-2, Export/));
  await user.click(await findButton("Start task"));
  const dialog = await screen.findByRole("dialog", { name: "Switch tasks?" });
  expect(dialog).toHaveTextContent("BO-1 · Search");
  expect(dialog).toHaveTextContent("AG-2 · Export");
  await user.click(button("Stay here"));
  expect(writes).toHaveBeenCalledTimes(1);
  await user.click(await findButton("Start task"));
  await user.click(await findButton("Switch tasks"));
  expect(await findButton(/AG-2, Export, Normal priority, In Progress/)).toBeVisible();
  expect(writes.mock.calls[2]?.[1]).toMatchObject({
    action: { type: "move", id: other.id, confirmFocus: search.id },
  });
});

test("Home distinguishes the note age from the pause, and Resume opens the card in context", async () => {
  const writes = vi.fn(() => snapshot([focused], "2", focused.id, focused.id));
  const user = mount(snapshot([paused], "1", paused.id), writes);
  await screen.findByText("Try keyboard ordering");
  expect(screen.getByText("6 days ago").parentElement).toHaveTextContent("Saved 6 days ago");
  expect(screen.getByText("1 day ago").parentElement).toHaveTextContent("Paused 1 day ago");
  await user.click(button("Resume task"));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Try keyboard ordering");
  expect(dialog).toHaveTextContent("offline.rs");
  expect(dialog).toHaveTextContent("Pause task");
  await user.keyboard("{Escape}");
  expect(button("Board")).toHaveAttribute("aria-current", "page");
  expect(writes).toHaveBeenCalledWith(
    "task_action",
    expect.objectContaining({ action: { type: "resume", id: search.id } }),
  );
  expect(age(now + day, now)).toBe(new Date(now + day).toLocaleDateString());
});

test("an idle draft stays separate after Escape, and continuing it saves and pauses once", async () => {
  const draft = {
    ...emptyFields,
    lastResult: "Search works",
    nextAction: "Try keyboard ordering again",
    reference: "offline.rs",
    at: now,
  };
  const kept = { ...focused, draft };
  const saved = { ...kept, note: draft, draft: null, pausedAt: now };
  const writes = vi.fn((cmd: string, payload: unknown) => {
    if (cmd === "begin_note_edit") return "editor-token";
    if (cmd === "save_draft") return { session, revision: "2" };
    if (cmd === "finish_note" && (payload as { finish: { type: string } }).finish.type === "leave")
      return snapshot([kept], "2", search.id, search.id);
    if (cmd === "finish_note") return snapshot([saved], "3", search.id);
    throw Error(cmd);
  });
  const user = mount(snapshot([focused], "1", search.id, search.id), writes);
  await user.click(await findButton("Edit note"));
  await user.type(await screen.findByLabelText("Next action"), " again");
  expect(await screen.findByText("Draft saved locally", {}, { timeout: 2000 })).toBeVisible();
  expect(writes.mock.calls.filter(([cmd]) => cmd === "save_draft")).toHaveLength(1);
  await user.keyboard("{Escape}");
  expect(await screen.findByText("Recovered draft")).toBeVisible();
  expect(screen.getByText("Try keyboard ordering")).toBeVisible();
  expect(screen.queryByText("Try keyboard ordering again")).not.toBeInTheDocument();
  await user.click(button("Continue draft"));
  expect(await screen.findByLabelText("Next action")).toHaveValue("Try keyboard ordering again");
  await user.keyboard("{Escape}");
  await user.click(await findButton("Pause task"));
  await user.click(await findButton("Save & pause"));
  expect(await screen.findByText("Try keyboard ordering again")).toBeVisible();
  expect(button("Resume task")).toBeVisible();
  expect(writes.mock.calls.at(-1)?.[1]).toMatchObject({
    change: { version: { revision: "2" } },
    finish: {
      type: "save",
      pause: true,
      note: { type: "replace", fields: { nextAction: draft.nextAction } },
    },
  });
});

test("a failed draft write keeps the text, offers Retry and flushes pending input before dismissal", async () => {
  const writes = vi
    .fn()
    .mockResolvedValueOnce("editor-token")
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce({ session, revision: "2" })
    .mockResolvedValueOnce({ session, revision: "3" })
    .mockResolvedValueOnce(
      snapshot(
        [{ ...focused, draft: { ...emptyFields, nextAction: "One more", at: now } }],
        "3",
        search.id,
        search.id,
      ),
    );
  const user = mount(snapshot([{ ...focused, note: null }], "1", search.id, search.id), writes);
  await user.click(await findButton("Add note"));
  const field = await screen.findByLabelText("Next action");
  await user.type(field, "One");
  await user.tab();
  expect(await screen.findByRole("alert")).toHaveTextContent("disk is full");
  expect(field).toHaveValue("One");
  await user.click(button("Retry"));
  expect(await screen.findByText("Draft saved locally")).toBeVisible();
  await user.type(field, " more{Escape}");
  expect(await screen.findByText("Recovered draft")).toBeVisible();
  expect(writes.mock.calls.at(-2)?.[1]).toMatchObject({ fields: { nextAction: "One more" } });
  expect(writes.mock.calls.at(-1)?.[1]).toMatchObject({
    change: { version: { revision: "3" } },
    finish: { type: "leave" },
  });
});

test("Settings blocks transfer until an archived project's pending draft is resolved", async () => {
  const archived = {
    ...paused,
    archived: true,
    draft: { ...emptyFields, at: now, nextAction: "Unfinished" },
  };
  const home = snapshot([]);
  home.archivedProjects = snapshot([archived]).projects;
  const resolved = { ...home, archivedProjects: snapshot([{ ...archived, draft: null }]).projects };
  const writes = vi.fn(() => resolved);
  const user = mount(home, writes);
  await user.click(await findButton("Settings"));
  expect(button("Create backup")).toBeDisabled();
  expect(button("Restore backup")).toBeDisabled();
  expect(screen.getByText("Agility · Archived")).toBeVisible();
  await user.click(button("Discard"));
  await user.click(await findButton("Discard draft"));
  expect(await findButton("Create backup")).toBeEnabled();
  expect(writes).toHaveBeenCalledWith(
    "task_action",
    expect.objectContaining({ action: { type: "discardDraft", id: search.id } }),
  );
});

test("an older in-flight draft cannot race a final save, and superseded typing is coalesced", async () => {
  let acknowledge!: (version: { session: string; revision: string }) => void;
  const first = new Promise((resolve) => {
    acknowledge = resolve;
  });
  const home = snapshot([search]);
  const writes = vi
    .fn()
    .mockResolvedValueOnce("token")
    .mockReturnValueOnce(first)
    .mockResolvedValueOnce({ session, revision: "3" })
    .mockResolvedValueOnce(snapshot([search], "4"));
  mockIPC(writes);
  const editor = await NoteSession.open(home.version, search);
  const a = editor.flush({ ...emptyFields, nextAction: "A" });
  const b = editor.flush({ ...emptyFields, nextAction: "B" });
  const fields = { ...emptyFields, nextAction: "C" };
  const c = editor.flush(fields);
  const save = editor.finish({ type: "save", note: { type: "replace", fields }, pause: false }, fields);
  expect(writes.mock.calls.map((call) => call[0])).toEqual(["begin_note_edit", "save_draft"]);
  acknowledge({ session, revision: "2" });
  await Promise.all([a, b, c, save]);
  expect(writes.mock.calls.map((call) => call[0])).toEqual([
    "begin_note_edit",
    "save_draft",
    "save_draft",
    "finish_note",
  ]);
  expect(writes.mock.calls[2]?.[1]).toMatchObject({
    change: { version: { revision: "2" } },
    fields,
    edit: { sequence: 2 },
  });
  expect(writes.mock.calls[3]?.[1]).toMatchObject({
    change: { version: { revision: "3" } },
    edit: { sequence: 3 },
  });
});

test("a lost acknowledgement replays the exact draft request before committing newer input", async () => {
  const home = snapshot([search]);
  const writes = vi
    .fn()
    .mockResolvedValueOnce("token")
    .mockRejectedValueOnce(new Error("reply lost"))
    .mockResolvedValueOnce({ session, revision: "2" })
    .mockResolvedValueOnce({ session, revision: "3" })
    .mockResolvedValueOnce(snapshot([search], "3"));
  mockIPC(writes);
  const editor = await NoteSession.open(home.version, search);
  await expect(editor.flush({ ...emptyFields, lastResult: "Older" })).rejects.toThrow("reply lost");
  await editor.finish({ type: "leave" }, { ...emptyFields, lastResult: "Latest" });
  expect(writes.mock.calls[1]?.[1]).toEqual(writes.mock.calls[2]?.[1]);
  expect(writes.mock.calls[3]?.[1]).toMatchObject({
    fields: { lastResult: "Latest" },
    edit: { sequence: 2 },
  });
  expect(writes.mock.calls[4]?.[1]).toMatchObject({
    change: { version: { revision: "3" } },
    edit: { sequence: 3 },
  });
});

test("retry uses corrected details and a newly captured task is visible even from a filtered archive", async () => {
  const writes = vi
    .fn()
    .mockRejectedValueOnce("busy")
    .mockResolvedValueOnce(snapshot([search, other], "2"));
  const user = mount(snapshot([search]), writes);
  await user.click(await findButton("Backlog"));
  await user.click(button("Archived"));
  await user.type(screen.getByRole("searchbox"), "unrelated");
  await user.click(button("New task"));
  const title = await screen.findByLabelText("Title");
  await user.type(title, "Expor{Enter}");
  await screen.findByRole("alert");
  await user.type(title, "t");
  await user.click(button("Retry"));
  expect(await findButton(/AG-2, Export/)).toBeVisible();
  expect(writes.mock.calls[1]?.[1]).toMatchObject({ action: { details: { title: "Export" } } });
  expect(writes.mock.calls[1]?.[1].change.operationId).not.toBe(writes.mock.calls[0]?.[1].change.operationId);
  expect(screen.getByRole("searchbox")).toHaveValue("");
});

test("holding a dragged card near the edge scrolls a tall board and canceling sends no write", async () => {
  const writes = vi.fn();
  const user = mount(snapshot([search, other]), writes);
  await user.click(await findButton("Board"));
  const card = button(/AG-2, Export/);
  const height = vi
    .spyOn(document.documentElement, "scrollHeight", "get")
    .mockReturnValue(window.innerHeight + 120);
  const scroll = vi.fn();
  vi.stubGlobal("scrollTo", scroll);
  try {
    const pointer = {
      clientX: 50,
      clientY: 100,
      pointerId: 3,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
    };
    fireEvent.pointerDown(card, pointer);
    fireEvent.pointerMove(card, { ...pointer, clientY: window.innerHeight - 6 });
    await waitFor(() => expect(scroll).toHaveBeenCalledWith(0, 14));
    fireEvent.pointerCancel(card, pointer);
    expect(card).not.toHaveClass("dragging");
    expect(writes).not.toHaveBeenCalled();
  } finally {
    height.mockRestore();
  }
});

test.each(["keyboard", "pointer"])(
  "a %s can reorder Ready, retry Testing, finish and reopen the same card",
  async (mode) => {
    const a: Task = { ...search, stage: "ready" };
    const b: Task = { ...other, stage: "ready", note: paused.note };
    const steps = [
      ["ready", "ArrowUp"],
      ["in_progress", "ArrowRight"],
      ["testing", "ArrowRight"],
      ["in_progress", "ArrowLeft"],
      ["testing", "ArrowRight"],
      ["done", "ArrowRight"],
      ["in_progress", "Reopen task"],
    ] as const;
    let next = 0;
    const writes = vi.fn(() => {
      const stage = steps[next++]![0];
      const moved = { ...b, stage };
      const focus = stage === "in_progress" || stage === "testing" ? b.id : null;
      return snapshot(stage === "ready" ? [moved, a] : [a, moved], String(next + 1), focus, focus);
    });
    const user = mount(snapshot([a, b]), writes);
    const board = await findButton("Board");
    if (mode === "keyboard") {
      board.focus();
      await user.keyboard("{Enter}");
    } else await user.click(board);
    const exportCard = () => button(/AG-2, Export/);
    const lanes = screen.getAllByRole("region");
    lanes.forEach((lane, i) =>
      vi.spyOn(lane, "getBoundingClientRect").mockReturnValue(new DOMRect(200 * i, 0, 175, 510)),
    );
    const first = button(/AG-1, Search/);
    vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(200, 60, 175, 120));
    if (mode === "keyboard") exportCard().focus();
    for (const [index, [stage, key]] of steps.entries()) {
      const lane = screen.getByRole("region", { name: stageNames[stage] });
      const card = exportCard();
      if (key === "Reopen task") {
        if (mode === "keyboard") await user.keyboard("{Enter}");
        else await user.click(card);
        const dialog = within(await screen.findByRole("dialog"));
        expect(dialog.getByText("Try keyboard ordering")).toBeVisible();
        const reopen = dialog.getByRole("button", { name: key });
        if (mode === "keyboard") {
          reopen.focus();
          await user.keyboard("{Enter}");
        } else await user.click(reopen);
      } else if (mode === "keyboard") {
        await user.keyboard("{Alt>}{" + key + "}{/Alt}");
      } else {
        const start = {
          clientX: card.closest("section")!.getBoundingClientRect().left + 60,
          clientY: 240,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          button: 0,
        };
        const end = { ...start, clientX: lane.getBoundingClientRect().left + 55, clientY: 80 };
        fireEvent.pointerDown(card, start);
        fireEvent.pointerMove(card, end);
        fireEvent.pointerUp(card, end);
      }
      await waitFor(() => expect(writes).toHaveBeenCalledTimes(index + 1));
      expect(writes).toHaveBeenLastCalledWith(
        "task_action",
        expect.objectContaining({
          action: { type: "move", id: b.id, stage, before: index === 0 ? a.id : undefined },
        }),
      );
      await waitFor(() => expect(within(lane).getAllByRole("button")[0]).toHaveFocus());
      expect(screen.getAllByRole("button", { name: /AG-2, Export/ })).toHaveLength(1);
      expect(
        screen.getByText("AG-2 · " + stageNames[stage] + " · 1 of " + (index === 0 ? "2" : "1")),
      ).toBeVisible();
    }
  },
);

const testsCheck = {
  id: "8bbfe71b-2fc8-4598-bf4e-7877d3406850",
  label: "Run tests",
  status: "pending" as const,
  fromProject: true,
};
const personal = {
  id: "3ba262ab-ea79-42ba-b665-4a45802f8f08",
  label: "Test the keyboard",
  status: "pending" as const,
  fromProject: false,
};
const checking: Task = { ...focused, stage: "testing", checks: [testsCheck] };

test("the last check can be ticked by keyboard without completing the task or closing its details", async () => {
  const passed: Task = { ...checking, checks: [{ ...testsCheck, status: "passed" }] };
  const writes = vi
    .fn()
    .mockResolvedValueOnce(snapshot([passed], "2", passed.id, passed.id))
    .mockResolvedValueOnce(snapshot([{ ...passed, stage: "done" }], "3"));
  const user = mount(snapshot([checking], "1", checking.id, checking.id), writes);
  await user.click(await findButton("0 of 1 check passed"));
  const box = await screen.findByRole("checkbox", { name: testsCheck.label });
  box.focus();
  await user.keyboard(" ");
  await waitFor(() => expect(box).toBeChecked());
  expect(box).toHaveFocus();
  expect(within(screen.getByRole("dialog")).getByText("1 of 1 check passed")).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]?.[1]).toMatchObject({
    action: { type: "setCheck", id: checking.id, checkId: testsCheck.id, status: "passed" },
  });
  await user.click(button("Mark done"));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(button(/AG-1, Search, Normal priority, Done, 1 of 1 check passed/));
  expect(await screen.findByRole("checkbox", { name: testsCheck.label })).toBeDisabled();
  expect(screen.queryByText("Add check")).not.toBeInTheDocument();
  expect(button("Reopen task")).toBeEnabled();
});

test("skips are reversible and never increase the number passed", async () => {
  const skipped: Task = { ...checking, checks: [{ ...testsCheck, status: "skipped" }] };
  const writes = vi
    .fn()
    .mockResolvedValueOnce(snapshot([skipped], "2"))
    .mockResolvedValueOnce(snapshot([checking], "3"));
  const user = mount(snapshot([checking]), writes);
  await user.click(await findButton(/AG-1, Search/));
  await user.click(button("Skip Run tests"));
  expect(await screen.findByText("0 of 1 check passed · 1 skipped")).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Run tests" })).not.toBeChecked();
  await user.click(button("Undo skip for Run tests"));
  expect(await screen.findByText("0 of 1 check passed")).toBeVisible();
  expect(writes.mock.calls.map((call) => call[1].action.status)).toEqual(["skipped", "pending"]);
});

test("add and edit keep text through failure, reject duplicates and require confirmation for removal", async () => {
  const added = { ...checking, checks: [testsCheck, personal] };
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(snapshot([added], "2"))
    .mockResolvedValueOnce(snapshot([checking], "3"));
  const user = mount(snapshot([checking]), writes);
  await user.click(await findButton(/AG-1, Search/));
  await user.click(button("Add check"));
  const field = screen.getByRole("textbox", { name: "New check" });
  expect(field).toHaveFocus();
  await user.type(field, " Run tests ");
  expect(button("Save check")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("already");
  await user.clear(field);
  await user.type(field, personal.label + "{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("disk is full");
  expect(field).toHaveValue(personal.label);
  await user.click(button("Retry"));
  expect(await screen.findByRole("checkbox", { name: personal.label })).toBeVisible();
  expect(writes.mock.calls[0]?.[1]).toEqual(writes.mock.calls[1]?.[1]);
  expect(button("Add check")).toHaveFocus();
  await user.click(button("Edit check " + personal.label));
  await user.keyboard("{Escape}");
  expect(button("Edit check " + personal.label)).toHaveFocus();
  await user.click(button("Edit check " + personal.label));
  await user.click(button("Remove…"));
  expect(button("Keep check")).toHaveFocus();
  expect(writes).toHaveBeenCalledTimes(2);
  await user.click(button("Remove check"));
  await waitFor(() =>
    expect(screen.queryByRole("checkbox", { name: personal.label })).not.toBeInTheDocument(),
  );
  expect(writes.mock.calls[2]?.[1]).toMatchObject({
    action: { type: "removeCheck", id: checking.id, checkId: personal.id },
  });
  expect(button("Add check")).toHaveFocus();
});

test("an older task can explicitly take the new project list and keep the same resume note", async () => {
  const initial = snapshot([focused], "1", focused.id, focused.id);
  initial.projects[0]!.definition = [testsCheck.label];
  const writes = vi.fn(() => snapshot([{ ...focused, checks: [testsCheck] }], "2", focused.id, focused.id));
  const user = mount(initial, writes);
  await user.click(await findButton(/AG-1, Search/));
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  await user.click(button("Use project checks"));
  expect(await screen.findByRole("checkbox", { name: testsCheck.label })).not.toBeChecked();
  expect(within(screen.getByRole("dialog")).getByText("Try keyboard ordering")).toBeVisible();
  expect(writes).toHaveBeenCalledWith(
    "task_action",
    expect.objectContaining({ action: { type: "applyDefinition", id: focused.id } }),
  );
  expect(screen.queryByText("Use project checks")).not.toBeInTheDocument();
});

test("a direct move lists only unresolved checks and confirmation preserves the insertion anchor", async () => {
  const early: Task = { ...search, checks: [{ ...personal, status: "passed" }] };
  const done: Task = { ...other, stage: "done", checksStarted: true };
  const initial = snapshot([early, done]);
  initial.projects[0]!.definition = [personal.label, testsCheck.label];
  const writes = vi
    .fn()
    .mockRejectedValueOnce("pendingChecks")
    .mockRejectedValueOnce("pendingChecks")
    .mockResolvedValueOnce(
      snapshot(
        [
          {
            ...early,
            stage: "done",
            checksStarted: true,
            checks: [
              { ...personal, status: "passed", fromProject: true },
              { ...testsCheck, status: "skipped" },
            ],
          },
          done,
        ],
        "2",
      ),
    );
  const user = mount(initial, writes);
  await user.click(await findButton("Board"));
  button(/AG-1, Search/).focus();
  await user.keyboard("m");
  async function tryDone() {
    await user.selectOptions(await screen.findByLabelText("Column"), "done");
    await user.selectOptions(screen.getByLabelText("Position"), done.id);
    await user.click(button("Move task"));
    const dialog = within(await screen.findByRole("dialog", { name: "Finish with open checks?" }));
    expect(dialog.getByText("Run tests")).toBeVisible();
    expect(dialog.queryByText(personal.label)).not.toBeInTheDocument();
    expect(button("Go back")).toHaveFocus();
  }
  await tryDone();
  await user.keyboard("{Escape}");
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]?.[1].action.skipPending).toBeUndefined();
  await tryDone();
  await user.click(button("Skip remaining and mark done"));
  expect(
    await findButton(/AG-1, Search, Normal priority, Done, 1 of 2 checks passed · 1 skipped/),
  ).toBeVisible();
  expect(writes.mock.calls[2]?.[1]).toMatchObject({
    action: { type: "move", id: early.id, stage: "done", before: done.id, skipPending: true },
  });
});
