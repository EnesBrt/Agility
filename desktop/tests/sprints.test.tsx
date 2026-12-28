import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { Sprint, Task } from "../src/workspace/client";
import { localDay } from "../src/workspace/sprints";
import {
  button,
  findButton,
  focused,
  mount,
  now,
  other,
  projectId,
  search,
  snapshot,
  third,
} from "./workspace";

const done: Task = { ...search, stage: "done", checksStarted: true };
const goal = "Make offline search usable";
const first = { taskId: search.id, optional: false, titleAtEnd: null, stageAtEnd: null };
const second = { taskId: other.id, optional: true, titleAtEnd: null, stageAtEnd: null };
const active: Sprint = {
  id: "ede599fe-e97a-4649-8023-61a991d886d9",
  number: 1,
  goal,
  startedAt: now,
  endedAt: null,
  sessions: [],
  review: { type: "sessions", count: 5 },
  items: [first, second],
};
const draft: Sprint = { ...active, startedAt: null };
const closed: Sprint = {
  ...active,
  endedAt: now,
  items: [
    { ...first, titleAtEnd: "Original search", stageAtEnd: "done" },
    { ...second, titleAtEnd: other.title, stageAtEnd: "backlog" },
  ],
};

function board(tasks: Task[], sprint: Sprint, revision = "1") {
  const home = snapshot(tasks, revision);
  home.projects[0]!.sprints = [sprint];
  return home;
}

test("planning requires a goal and an essential task, and search keeps hidden selections", async () => {
  const tasks = [search, other, { ...third, archived: true }, { ...done, id: "otherDone", code: "AG-4" }];
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(board(tasks, active, "2"));
  const user = mount(snapshot(tasks), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Plan sprint"));
  const field = screen.getByLabelText("Sprint goal");
  expect(field).toHaveFocus();
  expect(screen.getByLabelText("Session target")).toHaveValue(5);
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  await user.type(field, "  ");
  await user.click(button("Start sprint"));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a goal");
  fireEvent.change(field, { target: { value: " " + goal + " " } });
  await user.click(screen.getByLabelText("Include AG-2 Export"));
  await user.selectOptions(screen.getByLabelText("Scope for AG-2"), "optional");
  await user.click(button("Start sprint"));
  expect(screen.getByRole("alert")).toHaveTextContent("at least one essential");
  expect(writes).not.toHaveBeenCalled();
  await user.type(screen.getByRole("searchbox"), "ag-1{Enter}");
  expect(screen.queryByLabelText("Include AG-2 Export")).toBeNull();
  await user.click(screen.getByLabelText("Include AG-1 Search"));
  expect(screen.getByText("1 essential · 1 optional")).toBeVisible();
  await user.click(button("Start sprint"));
  expect(await screen.findByRole("alert")).toHaveTextContent("disk is full");
  expect(field).toHaveValue(" " + goal + " ");
  expect(screen.getByRole("searchbox")).toHaveValue("ag-1");
  await user.click(button("Retry"));
  expect(await screen.findByRole("heading", { name: goal })).toBeVisible();
  expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
  expect(writes.mock.calls[0]).toMatchObject([
    "sprint_action",
    {
      action: {
        type: "save",
        start: true,
        goal,
        review: active.review,
        projectId,
        items: [
          { taskId: other.id, optional: true },
          { taskId: search.id, optional: false },
        ],
      },
    },
  ]);
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "1");
  await waitFor(() => expect(screen.getByRole("heading", { name: goal })).toHaveFocus());
});

test("a goal can be saved before adding tasks and discarding it requires confirmation", async () => {
  const writes = vi
    .fn()
    .mockResolvedValueOnce(board([], { ...draft, items: [] }, "2"))
    .mockResolvedValueOnce(snapshot([], "3"));
  const user = mount(snapshot([]), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Plan sprint"));
  fireEvent.change(screen.getByLabelText("Sprint goal"), { target: { value: goal } });
  await user.click(button("Save draft"));
  await user.click(await findButton("Home"));
  await user.click(button(/Sprint 1 · Draft.*0 selected/));
  expect(screen.queryByRole("progressbar")).toBeNull();
  await user.click(button("Discard plan"));
  expect(button("Cancel")).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(writes).toHaveBeenCalledTimes(1);
  await user.click(button("Discard plan"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Discard plan" }));
  expect(await findButton("Plan sprint")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "save",
    projectId,
    goal,
    start: false,
    review: draft.review,
    items: [],
  });
  expect(writes.mock.calls[1]?.[1].action).toEqual({ type: "discard", projectId, id: draft.id });
});

test("a saved draft can switch to a valid calendar day and start without changing task roles", async () => {
  const date = "2096-02-29";
  const scheduled: Sprint = { ...active, review: { type: "date", date } };
  const writes = vi.fn().mockResolvedValueOnce(board([search, other], scheduled, "2"));
  const user = mount(board([search, other], draft), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Continue planning"));
  expect(screen.getByLabelText("Sprint goal")).toHaveValue(goal);
  expect(screen.getByLabelText("Scope for AG-2")).toHaveValue("optional");
  const sessions = screen.getByLabelText("Session target");
  for (const value of ["0", "1.5", "1000", ""]) {
    fireEvent.change(sessions, { target: { value } });
    await user.click(button("Start sprint"));
    expect(sessions).toBeInvalid();
  }
  await user.selectOptions(screen.getByLabelText("Plan by"), "date");
  const day = screen.getByLabelText("Review date");
  expect(day).toHaveAttribute("min", localDay());
  fireEvent.change(day, { target: { value: "2001-03-01" } });
  await user.click(button("Start sprint"));
  expect(day).toBeInvalid();
  expect(writes).not.toHaveBeenCalled();
  fireEvent.change(day, { target: { value: date } });
  await user.click(button("Start sprint"));
  expect(await findButton("Edit sprint")).toBeVisible();
  const expected = new Date(2096, 1, 29).toLocaleDateString(undefined, { dateStyle: "medium" });
  expect(screen.getByText(/Review on/)).toHaveTextContent(expected);
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "save",
    projectId,
    goal,
    id: draft.id,
    start: true,
    review: scheduled.review,
    items: [
      { taskId: search.id, optional: false },
      { taskId: other.id, optional: true },
    ],
  });
});

test("the board and backlog show sprint roles, and a focused card can move from the sprint", async () => {
  const writes = vi.fn();
  const home = board([focused, other, third], active);
  home.resumeId = home.focusId = home.projects[0]!.resumeId = focused.id;
  const user = mount(home, writes);
  expect(await findButton("Sprint 1, Make offline search usable, 0 of 1 essential task done")).toBeVisible();
  await user.click(button("Board"));
  expect(button(/AG-1, Search,.*Sprint 1 · Essential/)).toBeVisible();
  expect(button(/AG-2, Export,.*Sprint 1 · Optional/)).toBeVisible();
  expect(button(/AG-3,/)).not.toHaveAccessibleName(/Sprint/);
  await user.click(button("Backlog"));
  await user.click(button(/AG-2, Export,.*Sprint 1 · Optional/));
  expect(screen.getByRole("dialog")).toHaveTextContent("Sprint 1 · Optional");
  await user.keyboard("{Escape}");
  await user.click(button("Sprint"));
  const item = button(/AG-1, Search, In Progress/);
  item.focus();
  await user.keyboard("m");
  expect(await screen.findByLabelText("Column")).toBeVisible();
  await user.keyboard("{Escape}");
  await user.click(item);
  expect(screen.getByRole("dialog")).toHaveTextContent("In focus");
  expect(writes).not.toHaveBeenCalled();
});

test("active edits lock completed tasks and replace a failed request when the user changes a field", async () => {
  const due: Sprint = { ...active, review: { type: "date", date: "2001-01-01" } };
  const changed: Sprint = { ...due, goal: "Make the search fast", items: [first] };
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(board([done, other, third], changed, "2"));
  const user = mount(board([done, other, third], due), writes);
  await user.click(await findButton("Sprint"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await user.click(button("Edit sprint"));
  expect(screen.getByLabelText("Review date")).toBeValid();
  expect(screen.getByLabelText("Include AG-1 Search")).toBeDisabled();
  expect(screen.getByLabelText("Scope for AG-1")).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
  await user.click(screen.getByLabelText("Include AG-2 Export"));
  await user.click(button("Save changes"));
  expect(await findButton("Retry")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Sprint goal"), { target: { value: changed.goal } });
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  await user.click(button("Save changes"));
  expect(await screen.findByRole("heading", { name: changed.goal })).toBeVisible();
  expect(writes.mock.calls[1]?.[1].change.operationId).not.toBe(writes.mock.calls[0]?.[1].change.operationId);
  expect(writes.mock.calls[1]?.[1].action).toEqual({
    type: "save",
    projectId,
    goal: changed.goal,
    id: active.id,
    start: true,
    review: due.review,
    items: [{ taskId: search.id, optional: false }],
  });
});

test("explicitly ending preserves the closing result and offers just unfinished work in the next plan", async () => {
  const writes = vi.fn().mockResolvedValueOnce(board([done, other, third], closed, "2"));
  const user = mount(board([done, other, third], active), writes);
  await user.click(await findButton("Sprint"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "1 of 1 essential task done");
  await user.click(button("End sprint"));
  expect(button("Cancel")).toHaveFocus();
  expect(screen.getByRole("dialog")).toHaveTextContent("carry 1 unfinished task");
  await user.click(button("Cancel"));
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("End sprint"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "End sprint" }));
  expect(await screen.findByText("Past sprints")).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]).toMatchObject([
    "sprint_action",
    { action: { type: "end", id: active.id, projectId } },
  ]);
  await user.click(screen.getByText(goal));
  expect(screen.getByText("Original search")).toBeVisible();
  expect(screen.getByText("Done", { selector: ".stage" })).toBeVisible();
  await user.click(button("Plan sprint"));
  expect(screen.getByText("0 essential · 0 optional")).toBeVisible();
  await user.click(screen.getByLabelText("Include AG-3 Search shortcuts"));
  await user.click(button("Carry over 1 unfinished task"));
  expect(screen.getByLabelText("Scope for AG-2")).toHaveValue("optional");
  expect(screen.getByLabelText("Scope for AG-3")).toHaveValue("essential");
  expect(screen.queryByLabelText("Include AG-1 Search")).toBeNull();
  await user.click(button("Cancel"));
  expect(writes).toHaveBeenCalledTimes(1);
});

test("reopened, newly finished and archived work cannot be silently carried over", async () => {
  const old: Sprint = {
    ...closed,
    items: [...closed.items, { ...second, taskId: third.id, titleAtEnd: third.title, stageAtEnd: "ready" }],
  };
  const writes = vi.fn();
  const user = mount(board([search, { ...other, stage: "done" }, { ...third, archived: true }], old), writes);
  await user.click(await findButton("Sprint"));
  await user.click(screen.getByText(goal));
  expect(screen.getByText("Original search")).toBeVisible();
  expect(screen.getByText("1 of 1 essential task done")).toBeVisible();
  await user.click(button("Plan sprint"));
  expect(screen.queryByRole("button", { name: /Carry over/ })).toBeNull();
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(screen.getByLabelText("Include AG-1 Search")).not.toBeChecked();
  expect(writes).not.toHaveBeenCalled();
});

test("Sprint follows the project on Home and stays open when the user switches projects", async () => {
  const home = snapshot([other], "1", focused.id, focused.id);
  const recent = {
    ...home.projects[0]!,
    id: "ab25646b-1d19-422b-a818-86f4f014ff2b",
    code: "BO",
    name: "Books",
    tasks: [{ ...focused, code: "BO-1" }],
    sprints: [{ ...active, items: [first] }],
  };
  home.projects[0]!.resumeId = null;
  home.projects.push(recent);
  const writes = vi
    .fn()
    .mockResolvedValueOnce({ ...home, projects: [recent, home.projects[0]] })
    .mockResolvedValueOnce(home);
  const user = mount(home, writes);
  await user.click(await findButton(/Sprint 1, Make offline/));
  expect(await findButton(/BO-1, Search, In Progress/)).toBeVisible();
  expect(writes.mock.calls[0]).toMatchObject(["open_project", { id: recent.id }]);
  await user.click(button(/Switch project, current project Books/));
  await user.click(await findButton("Agility"));
  expect(await screen.findByRole("heading", { name: "Plan your first sprint" })).toBeVisible();
  expect(button("Sprint")).toHaveAttribute("aria-current", "page");
  expect(button(/AG-2, Export/)).toBeVisible();
  expect(screen.queryByText(goal)).toBeNull();
  expect(writes.mock.calls[1]).toMatchObject(["open_project", { id: projectId }]);
});

test("capturing a task from a draft keeps it in Backlog until explicitly selected", async () => {
  const empty = { ...draft, items: [] };
  const writes = vi.fn().mockResolvedValueOnce(board([search], empty, "2"));
  const user = mount(board([], empty), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Add a task"));
  await user.type(screen.getByLabelText("Title"), "Search{Enter}");
  expect(await screen.findByText(/AG-1 added to Backlog/)).toHaveTextContent("Edit the plan to include it.");
  await waitFor(() => expect(screen.getByRole("heading", { name: goal })).toHaveFocus());
  expect(screen.queryByRole("button", { name: /AG-1, Search/ })).toBeNull();
  await user.click(button("Continue planning"));
  expect(screen.getByLabelText("Include AG-1 Search")).not.toBeChecked();
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]).toMatchObject(["task_action", { action: { type: "add", projectId } }]);
});

test("archiving the last essential task warns first and never shows a finished sprint", async () => {
  const removed = board([{ ...search, archived: true }, other], { ...active, items: [second] }, "2");
  const writes = vi.fn().mockResolvedValueOnce(removed);
  const user = mount(board([search, other], active), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button(/AG-1, Search/));
  await user.click(button("Archive"));
  expect(screen.getByRole("dialog")).toHaveTextContent("will leave the board and the active sprint");
  await user.click(button("Cancel"));
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Archive"));
  await user.click(button("Archive task"));
  expect(await screen.findByText("Choose an essential task to work toward this goal.")).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  await waitFor(() => expect(button(/AG-2, Export/)).toHaveFocus());
  expect(writes.mock.calls[0]).toMatchObject([
    "task_action",
    { action: { type: "archive", id: search.id, archived: true } },
  ]);
  await user.click(button("Board"));
  expect(button(/Sprint 1, Make offline search usable, No essential tasks/)).toBeVisible();
});

const entry = { id: "3e308b55-257b-4c91-b6f6-06376b8657ce", loggedAt: now, note: "Filter by title works" };
const logged = { ...active, sessions: [entry] };

test("a session is explicit, retryable and independent of the task progress bar", async () => {
  const tasks = [search, other];
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(board(tasks, logged, "2"));
  const user = mount(board(tasks, active), writes);
  await user.click(await findButton("Sprint"));
  expect(screen.getByText("0 of 5 sessions logged")).toBeVisible();
  await user.click(button("Log session"));
  expect(screen.getByRole("textbox", { name: /Session note/ })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Log session"));
  const dialog = within(screen.getByRole("dialog", { name: "Log a work session" }));
  const note = dialog.getByRole("textbox");
  fireEvent.change(note, { target: { value: "  " + entry.note + "  " } });
  await user.click(dialog.getByRole("button", { name: "Log session" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("disk is full");
  expect(note).toHaveValue("  " + entry.note + "  ");
  await user.click(button("Retry"));
  expect(await screen.findByText("1 of 5 sessions logged")).toBeVisible();
  expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
  expect(writes.mock.calls[0]).toMatchObject([
    "sprint_action",
    { action: { type: "logSession", id: active.id, projectId, note: entry.note } },
  ]);
  expect(screen.getByRole("progressbar", { name: "Essential tasks" })).toHaveAttribute("aria-valuenow", "0");
  await user.click(screen.getByText("Session log"));
  expect(screen.getByText(entry.note)).toBeVisible();
  await user.click(button("Home"));
  expect(button(/Sprint 1,.*1\/5 sessions/)).toBeVisible();
  await user.click(button("Board"));
  expect(button(/Sprint 1,.*1\/5 sessions/)).toBeVisible();
});

test("reaching and exceeding a session target never closes a sprint or changes a card", async () => {
  const tasks = [search, other];
  const target: Sprint = { ...active, review: { type: "sessions", count: 1 } };
  const one = { ...target, sessions: [entry] };
  const two = { ...one, sessions: [{ ...entry, note: "", id: "second" }, entry] };
  const writes = vi.fn().mockResolvedValueOnce(board(tasks, two, "2"));
  const user = mount(board(tasks, one), writes);
  await user.click(await findButton(/Target reached/));
  expect(screen.getByText("Target reached")).toBeVisible();
  expect(screen.getByText(/1 of 1 session logged/)).toBeVisible();
  await user.click(button("Log session"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Log session" }));
  expect(await screen.findByText(/2 sessions logged · Target 1/)).toBeVisible();
  expect(screen.getByText("Target reached")).toBeVisible();
  expect(button(/AG-1, Search, Backlog/)).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "logSession",
    id: active.id,
    projectId,
    note: "",
  });
});

test("correction confirms the exact entry, supports cancel, and updates the review signal", async () => {
  const target: Sprint = { ...active, review: { type: "sessions", count: 1 } };
  const reached = { ...target, sessions: [entry] };
  const writes = vi.fn().mockResolvedValueOnce(board([search, other], target, "2"));
  const user = mount(board([search, other], reached), writes);
  await user.click(await findButton("Sprint"));
  await user.click(screen.getByText("Session log"));
  await user.click(button("Remove session 1"));
  expect(button("Cancel")).toHaveFocus();
  expect(screen.getByRole("dialog")).toHaveTextContent("also remove its session note");
  await user.click(button("Cancel"));
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Remove session 1"));
  await user.click(button("Remove session"));
  expect(await screen.findByText("0 of 1 session logged")).toBeVisible();
  expect(screen.queryByText("Target reached")).toBeNull();
  expect(screen.queryByText("Session log")).toBeNull();
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "removeSession",
    id: active.id,
    projectId,
    sessionId: entry.id,
  });
});

test("date plans keep their logs and editing a failed note clears the previous retry", async () => {
  const dated: Sprint = { ...active, review: { type: "date", date: "2031-04-20" } };
  const tasks = [search, other];
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(board(tasks, { ...dated, sessions: [entry] }, "2"));
  const user = mount(board(tasks, dated), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Log session"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Log session" }));
  expect(await findButton("Retry")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: entry.note } });
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Log session" }));
  expect(await screen.findByText("1 session logged")).toBeVisible();
  expect(screen.getByText(/Review on/)).toBeVisible();
  expect(writes.mock.calls[1]?.[1].change.operationId).not.toBe(writes.mock.calls[0]?.[1].change.operationId);
  expect(writes.mock.calls[1]?.[1].action.note).toEqual(entry.note);
});

test("drafts cannot log work and past session notes are read-only", async () => {
  const home = board([done, other], { ...draft, id: "next", goal: "New work", number: 2 });
  home.projects[0]!.sprints.push({ ...closed, sessions: [entry] });
  const writes = vi.fn();
  const user = mount(home, writes);
  await user.click(await findButton("Sprint"));
  expect(screen.queryByRole("button", { name: "Log session" })).toBeNull();
  await user.click(screen.getByText(goal));
  await user.click(screen.getByText("Session log"));
  expect(screen.getByText(entry.note)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Remove session/ })).toBeNull();
  expect(writes).not.toHaveBeenCalled();
});
