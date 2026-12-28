import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { Assessment, Sprint, Task } from "../src/workspace/client";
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
  assessment: null,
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
  const assessment: Assessment = { outcome: "met", result: "", improvement: "" };
  const writes = vi.fn().mockResolvedValueOnce(board([done, other, third], { ...closed, assessment }, "2"));
  const user = mount(board([done, other, third], active), writes);
  await user.click(await findButton("Sprint"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "1 of 1 essential task done");
  await user.click(button("Review sprint"));
  expect(screen.getByLabelText("Goal outcome")).toHaveFocus();
  expect(screen.getByRole("dialog")).toHaveTextContent("carry 1 unfinished task");
  await user.click(button("Cancel"));
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Review sprint"));
  await user.selectOptions(screen.getByLabelText("Goal outcome"), "met");
  await user.click(button("Save and end sprint"));
  expect(await screen.findByText("Past sprints")).toBeVisible();
  expect(screen.getByText("Goal met")).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]).toMatchObject([
    "sprint_action",
    { action: { type: "review", id: active.id, projectId, end: true, assessment } },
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

const byGoal: Sprint = { ...active, review: { type: "goal" } };
const reflection: Assessment = {
  outcome: "partial",
  result: "Search works offline.\nLong titles still wrap.",
  improvement: "Try a small window earlier",
};

test("Goal only needs a goal and essential work, and sends no hidden date or session target", async () => {
  const tasks = [search, other];
  const writes = vi.fn().mockResolvedValueOnce(board(tasks, { ...byGoal, items: [first] }, "2"));
  const user = mount(snapshot(tasks), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Plan sprint"));
  const mode = screen.getByLabelText("Plan by");
  await user.selectOptions(mode, "date");
  fireEvent.change(screen.getByLabelText("Review date"), { target: { value: "1999-01-01" } });
  await user.selectOptions(mode, "goal");
  expect(screen.queryByLabelText("Review date")).toBeNull();
  expect(screen.queryByLabelText("Session target")).toBeNull();
  expect(mode).toHaveAccessibleDescription(/demonstrate the result/);
  await user.click(button("Start sprint"));
  expect(screen.getByLabelText("Sprint goal")).toBeInvalid();
  fireEvent.change(screen.getByLabelText("Sprint goal"), { target: { value: goal } });
  await user.click(button("Start sprint"));
  expect(screen.getByRole("alert")).toHaveTextContent("essential task");
  await user.click(screen.getByLabelText("Include AG-1 Search"));
  await user.click(button("Start sprint"));
  expect(await findButton("Review sprint")).toBeVisible();
  expect(screen.getByText("0 sessions logged")).toBeVisible();
  expect(screen.queryByText(/Review on|Target reached|Target of/)).toBeNull();
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "save",
    goal,
    review: { type: "goal" },
    items: [{ taskId: search.id, optional: false }],
    start: true,
    projectId,
  });
  await user.click(button("Edit sprint"));
  expect(screen.getByLabelText("Plan by")).toHaveValue("goal");
  expect(screen.queryByLabelText("Session target")).toBeNull();
});

test("reviewing a goal keeps the task evidence, session notes and goal outcome separate", async () => {
  const sprint = { ...byGoal, sessions: [entry] };
  const finished = { ...closed, review: byGoal.review, sessions: [entry], assessment: reflection };
  const writes = vi.fn().mockResolvedValueOnce(board([done, other], finished, "2"));
  const user = mount(board([done, other], sprint), writes);
  await user.click(await findButton("Sprint"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await user.click(button("Review sprint"));
  const dialog = within(screen.getByRole("dialog", { name: "Review sprint 1" }));
  const outcome = dialog.getByLabelText("Goal outcome");
  expect(outcome).toHaveValue("");
  expect(dialog.getByRole("button", { name: "Save draft" })).toBeDisabled();
  expect(dialog.getByText(/1\/1 essential done/)).toHaveTextContent("0/1 optional done");
  await user.click(dialog.getByText("Task results"));
  expect(dialog.getByRole("list", { name: "Task results" })).toHaveTextContent("AG-1");
  expect(dialog.getByRole("list", { name: "Task results" })).toHaveTextContent("Done");
  await user.click(dialog.getByText("Session log"));
  expect(dialog.getByText(entry.note)).toBeVisible();
  expect(dialog.queryByRole("button", { name: /Remove session/ })).toBeNull();
  await user.click(button("Save and end sprint"));
  expect(dialog.getByRole("alert")).toHaveTextContent("Choose an outcome");
  expect(outcome).toHaveFocus();
  expect(writes).not.toHaveBeenCalled();
  await user.selectOptions(outcome, "partial");
  fireEvent.change(dialog.getByLabelText(/Product result/), {
    target: { value: "  " + reflection.result + "  " },
  });
  fireEvent.change(dialog.getByLabelText(/Next time/), { target: { value: reflection.improvement } });
  await user.click(button("Save and end sprint"));
  expect(await screen.findByText("Partly met")).toBeVisible();
  expect(screen.getByText("Try next time")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "review",
    projectId,
    id: sprint.id,
    assessment: reflection,
    end: true,
  });
  await user.click(screen.getByText(goal));
  expect(screen.getByText(/Long titles still wrap/)).toBeVisible();
  expect(screen.getByText("Original search")).toBeVisible();
  expect(screen.getByText("1 of 1 essential task done")).toBeVisible();
  expect(screen.getAllByText(reflection.improvement)).toHaveLength(2);
  expect(screen.queryByRole("button", { name: /Review sprint|Continue review/ })).toBeNull();
});

test("save a review without an outcome, return via Home and finish it after a failed write", async () => {
  const tasks = [search, other];
  const partial = { outcome: null, result: "Needs a device check", improvement: "" };
  const waiting = { ...active, assessment: partial };
  const final: Assessment = { ...partial, outcome: "changed" };
  const history: Sprint = {
    ...active,
    endedAt: now,
    assessment: final,
    items: [
      { ...first, titleAtEnd: search.title, stageAtEnd: "backlog" },
      { ...second, titleAtEnd: other.title, stageAtEnd: "backlog" },
    ],
  };
  const writes = vi
    .fn()
    .mockResolvedValueOnce(board(tasks, waiting, "2"))
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(board(tasks, history, "3"));
  const user = mount(board(tasks, active), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Review sprint"));
  fireEvent.change(screen.getByLabelText(/Product result/), { target: { value: partial.result } });
  await user.click(button("Save draft"));
  expect(await findButton("Continue review")).toBeVisible();
  expect(screen.getByText("Review draft saved.").closest("header")).not.toBeNull();
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "review",
    id: active.id,
    projectId,
    assessment: partial,
    end: false,
  });
  expect(button(/AG-1, Search, Backlog/)).toBeVisible();
  await user.click(button("Home"));
  await user.click(button(/Sprint 1,.*Review draft/));
  await user.click(button("Continue review"));
  expect(screen.getByLabelText(/Product result/)).toHaveValue(partial.result);
  expect(screen.getByLabelText("Goal outcome")).toHaveValue("");
  await user.selectOptions(screen.getByLabelText("Goal outcome"), "changed");
  await user.click(button("Save and end sprint"));
  expect(await screen.findByRole("alert")).toHaveTextContent("disk is full");
  expect(screen.getByLabelText("Goal outcome")).toHaveValue("changed");
  expect(screen.getByLabelText(/Product result/)).toHaveValue(partial.result);
  await user.click(button("Retry"));
  expect(await screen.findByText("Goal changed")).toBeVisible();
  expect(screen.getByText("Sprint ended. Review saved.").closest("header")).not.toBeNull();
  expect(writes.mock.calls[1]).toEqual(writes.mock.calls[2]);
  expect(writes.mock.calls[2]?.[1].action).toEqual({
    type: "review",
    projectId,
    id: active.id,
    assessment: final,
    end: true,
  });
  expect(screen.getByText("2 unfinished tasks are available to carry over.")).toBeVisible();
});

test("a calendar review follows the local day across midnight and a wake without closing work", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  try {
    vi.setSystemTime(new Date(2028, 1, 28, 23, 59, 50));
    const dated: Sprint = { ...active, review: { type: "date", date: "2028-02-29" } };
    const writes = vi.fn();
    const user = mount(board([search, other], dated), writes);
    await user.click(await findButton("Sprint"));
    expect(screen.queryByText("Review today")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText("Review today")).toBeVisible();
    vi.setSystemTime(new Date(2028, 2, 5, 10, 0));
    fireEvent(window, new Event("focus"));
    expect(screen.getByText("Review due")).toBeVisible();
    expect(screen.getByText("0 sessions logged")).toBeVisible();
    expect(button("Review sprint")).toBeVisible();
    await user.click(button("Home"));
    expect(button(/Sprint 1,.*Review due/)).toBeVisible();
    expect(writes).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("a saved review can be cleared deliberately without closing the sprint", async () => {
  const tasks = [search, other];
  const existing = { ...logged, assessment: reflection };
  const writes = vi.fn().mockResolvedValueOnce(board(tasks, logged, "2"));
  const user = mount(board(tasks, existing), writes);
  await user.click(await findButton("Sprint"));
  await user.click(button("Edit sprint"));
  fireEvent.change(screen.getByLabelText("Sprint goal"), { target: { value: "Make search faster" } });
  expect(screen.getByText(/clears the draft outcome/)).toBeVisible();
  await user.keyboard("{Escape}");
  await user.click(button("Continue review"));
  expect(screen.getByLabelText("Goal outcome")).toHaveValue("partial");
  await user.selectOptions(screen.getByLabelText("Goal outcome"), "");
  await user.clear(screen.getByLabelText(/Product result/));
  await user.clear(screen.getByLabelText(/Next time/));
  expect(screen.getByText(/keeps the sprint open/)).toBeVisible();
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Clear draft"));
  expect(await findButton("Review sprint")).toBeVisible();
  expect(screen.getByText("1 of 5 sessions logged")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "review",
    id: active.id,
    projectId,
    end: false,
    assessment: { outcome: null, result: "", improvement: "" },
  });
});

test("changed review text after a failure replaces the retry, and older closes never imply goal success", async () => {
  const tasks = [search, other];
  const current = { ...active, id: "two", number: 2, goal: "Try review edits" };
  const home = board(tasks, current);
  home.projects[0]!.sprints.push(closed);
  const after = board(tasks, { ...current, assessment: reflection }, "2");
  after.projects[0]!.sprints.push(closed);
  const writes = vi.fn().mockRejectedValueOnce("full").mockResolvedValueOnce(after);
  const user = mount(home, writes);
  await user.click(await findButton("Sprint"));
  expect(screen.getByText("No review recorded")).toBeVisible();
  expect(screen.queryByText("Goal met")).toBeNull();
  await user.click(button("Review sprint"));
  await user.selectOptions(screen.getByLabelText("Goal outcome"), "unmet");
  await user.click(button("Save and end sprint"));
  expect(await findButton("Retry")).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Product result/), { target: { value: reflection.result } });
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  await user.selectOptions(screen.getByLabelText("Goal outcome"), "partial");
  fireEvent.change(screen.getByLabelText(/Next time/), { target: { value: reflection.improvement } });
  await user.click(button("Save draft"));
  expect(await findButton("Continue review")).toBeVisible();
  expect(screen.getByText("No review recorded")).toBeVisible();
  expect(writes.mock.calls[1]?.[1].change.operationId).not.toBe(writes.mock.calls[0]?.[1].change.operationId);
  expect(writes.mock.calls[1]?.[1].action).toEqual({
    type: "review",
    id: "two",
    projectId,
    end: false,
    assessment: reflection,
  });
});
