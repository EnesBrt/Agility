import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import type { BoardColumn, Home, Task } from "../src/workspace/client";
import { defaultColumns } from "../src/workspace/view";
import { limitWarnings } from "../src/workspace/workflow";
import { button, findButton, mount, other, focused, search, snapshot, third, projectId } from "./workspace";

const key = "aa61ce0d-94ed-40a5-90ab-1921643270c1";
const triage: BoardColumn = { id: key, stage: "backlog", name: "Triage", limit: 1 };
const parked: Task = { ...other, columnId: key };

function extended(home: Home, extra = triage, limit: number | null = null) {
  const columns = home.projects[0]!.columns;
  columns[0] = { ...columns[0]!, name: "Intake", limit };
  columns.splice(1, 0, extra);
  return home;
}

test("customize the board, validate names and retain the chosen stage and order", async () => {
  const before = snapshot([search]);
  const writes = vi.fn().mockResolvedValue(before);
  const user = mount(before, writes);
  await user.click(await findButton("Board"));
  await user.click(button("Customize board"));
  await user.click(button("Add column"));
  const input = screen.getByLabelText("Column 5 name");
  await waitFor(() => expect(input).toHaveFocus());
  await user.type(input, "Done");
  await user.click(button("Save board"));
  expect(screen.getByRole("alert")).toHaveTextContent("Only a column in the Done stage");
  await user.clear(input);
  await user.type(input, "Pick next");
  await user.selectOptions(screen.getByRole("combobox", { name: "Stage for Pick next" }), "ready");
  await user.type(screen.getByLabelText("Limit for Pick next"), "3");
  await user.click(button("Move Pick next left"));
  await waitFor(() => expect(screen.getByLabelText("Column 4 name")).toHaveFocus());
  const first = screen.getByLabelText("Column 1 name");
  await user.clear(first);
  await user.type(first, "  PICK Next ");
  await user.click(button("Save board"));
  expect(screen.getByRole("alert")).toHaveTextContent("different name");
  expect(writes).not.toHaveBeenCalled();
  await user.clear(first);
  await user.type(first, " Intake ");
  await user.click(button("Save board"));
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
  const expected = defaultColumns();
  expected[0]!.name = "Intake";
  expected.splice(3, 0, {
    id: expect.stringMatching(/^[\da-f-]{36}$/),
    name: "Pick next",
    stage: "ready",
    limit: 3,
  });
  expect(writes.mock.calls[0]?.[1].action).toEqual({ type: "configureBoard", projectId, columns: expected });
  expect(before.projects[0]!.columns).toEqual(defaultColumns());
});

test("preview a merge, revise after a warning and explicitly approve the new load", async () => {
  const before = extended(snapshot([search, parked]), triage, 1);
  const after = snapshot([search, other], "2");
  after.projects[0]!.columns[0] = { ...before.projects[0]!.columns[0]! };
  const writes = vi.fn().mockResolvedValue(after);
  const user = mount(before, writes);
  await user.click(await findButton("Board"));
  expect(screen.getByRole("region", { name: "Triage" })).toHaveTextContent("1/1");
  expect(screen.getByRole("heading", { name: "Triage 1 task, limit 1" })).toBeVisible();
  await user.click(button("Customize board"));
  expect(screen.queryByLabelText("Stage for Triage")).toBeNull();
  await user.click(button("Remove Triage"));
  expect(screen.getByRole("dialog")).toHaveTextContent("1 task from Triage will move to the end of Intake.");
  expect(screen.getByLabelText("Limit for Intake")).toHaveAccessibleDescription("2 tasks");
  await user.click(button("Save board"));
  expect(screen.getByRole("dialog", { name: "Exceed column limit?" })).toHaveTextContent(
    "Intake · 2 tasks with a limit of 1",
  );
  await user.click(button("Go back"));
  expect(screen.getByLabelText("Limit for Intake")).toHaveValue(1);
  expect(screen.queryByLabelText("Limit for Triage")).toBeNull();
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Save board"));
  await user.click(button("Allow this change"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "configureBoard",
    projectId,
    columns: after.projects[0]!.columns,
    proceedLimit: true,
  });
  expect(screen.getByRole("region", { name: "Intake" })).toHaveTextContent("2/1");
  expect(screen.getByRole("heading", { name: "Intake 2 tasks, limit 1, over limit" })).toBeVisible();
});

test("an adjacent same-stage column is its own destination and only lists its own cards", async () => {
  const before = extended(snapshot([search, third, parked]));
  const after = extended(snapshot([third, { ...search, columnId: key }, parked], "2"));
  const writes = vi.fn().mockResolvedValue(after);
  const user = mount(before, writes);
  await user.click(await findButton("Board"));
  const card = button(/^AG-1 Search/);
  card.focus();
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(screen.getByRole("dialog")).toHaveTextContent("Triage · 2 tasks");
  await user.click(button("Go back"));
  await waitFor(() => expect(card).toHaveFocus());
  await user.keyboard("m");
  const select = screen.getByRole("combobox", { name: "Column" });
  await user.selectOptions(select, key);
  const position = screen.getByRole("combobox", { name: "Position" });
  expect(within(position).getAllByRole("option")).toHaveLength(2);
  await user.selectOptions(position, parked.id);
  await user.click(button("Move task"));
  await user.click(button("Go back"));
  expect(select).toHaveValue(key);
  expect(position).toHaveValue(parked.id);
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Move task"));
  await user.click(button("Allow this change"));
  await waitFor(() => expect(button(/^AG-1 Search.*Triage/)).toHaveFocus());
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "move",
    id: search.id,
    stage: "backlog",
    columnId: key,
    before: parked.id,
    proceedLimit: true,
  });
  await user.click(button("Backlog"));
  await user.type(screen.getByLabelText("Find tasks"), "triage");
  expect(button(/^AG-2 Export/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^AG-3/ })).toBeNull();
});

test("quick capture checks the destination limit without losing the idea or unfinished checklist", async () => {
  const before = extended(snapshot([third, focused], "1", focused.id, focused.id), triage, 1);
  const after = extended(snapshot([third, other, focused], "2", focused.id, focused.id), triage, 1);
  const writes = vi.fn().mockResolvedValue(after);
  const user = mount(before, writes);
  await user.click(await findButton("Open task AG-1"));
  await user.click(button("Add check"));
  const check = screen.getByLabelText("New check");
  await user.type(check, "Keep this draft");
  await user.keyboard("{Control>}n{/Control}");
  const capture = within(await screen.findByRole("dialog", { name: "Quick capture" }));
  const title = capture.getByLabelText("Title");
  await user.type(title, "Export{Enter}");
  expect(screen.getByRole("dialog", { name: "Exceed column limit?" })).toHaveTextContent("Intake · 2 tasks");
  await user.keyboard("{Escape}");
  expect(title).toHaveValue("Export");
  expect(writes).not.toHaveBeenCalled();
  await user.click(title);
  await user.keyboard("{Enter}");
  await user.click(button("Allow this change"));
  expect(await screen.findByText("AG-2 added to Intake.")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action.proceedLimit).toBe(true);
  await waitFor(() => expect(check).toHaveFocus());
  expect(check).toHaveValue("Keep this draft");
});

test("limit approval stays separate from blocked-work and focus confirmations", async () => {
  const blocked = { ...other, links: { ...other.links, dependsOn: [third.id] } };
  const active = { ...focused, columnId: key };
  const review = { ...triage, stage: "in_progress" as const, name: "Peer review" };
  const before = extended(snapshot([blocked, third, active], "1", active.id, active.id), review);
  const after = extended(
    snapshot([third, active, { ...blocked, stage: "in_progress", columnId: key }], "2", other.id, other.id),
    review,
  );
  const writes = vi
    .fn()
    .mockRejectedValueOnce("blockedTask")
    .mockRejectedValueOnce("focusConflict")
    .mockResolvedValue(after);
  const user = mount(before, writes);
  await user.click(await findButton("Board"));
  button(/^AG-2 Export/).focus();
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Allow this change"));
  await user.click(await findButton("Proceed anyway"));
  await user.click(await findButton("Switch tasks"));
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(3));
  expect(writes.mock.calls[2]?.[1].action).toMatchObject({
    type: "move",
    stage: "in_progress",
    columnId: key,
    proceedLimit: true,
    proceedBlocked: true,
    confirmFocus: focused.id,
  });
});

test("restoring work targets the base backlog and does not count archived cards or unrelated limits", () => {
  const before = extended(snapshot([search, { ...third, archived: true }, parked]), triage, 1);
  expect(limitWarnings(before, { type: "archive", id: third.id, archived: false })).toEqual([
    "Intake · 2 tasks with a limit of 1",
  ]);
  expect(limitWarnings(before, { type: "archive", id: search.id, archived: true })).toEqual([]);
  expect(limitWarnings(before, { type: "move", id: parked.id, stage: "backlog", columnId: key })).toEqual([]);
  expect(limitWarnings(before, { type: "configureBoard", projectId, columns: defaultColumns() })).toEqual([]);
});

test("wide boards update both arrows immediately even when the webview delays scroll events", async () => {
  const writes = vi.fn();
  const user = mount(extended(snapshot([search, parked])), writes);
  await user.click(await findButton("Board"));
  const first = screen.getByRole("region", { name: "Intake" });
  const second = screen.getByRole("region", { name: "Triage" });
  const grid = first.parentElement!;
  Object.defineProperties(grid, { clientWidth: { value: 420 }, scrollWidth: { value: 820 } });
  vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(12, 0, 180, 400));
  vi.spyOn(second, "getBoundingClientRect").mockReturnValue(new DOMRect(212, 0, 180, 400));
  fireEvent.scroll(grid);
  const left = button("Scroll board left");
  const right = button("Scroll board right");
  expect(left).toHaveAttribute("aria-disabled", "true");
  expect(right).toHaveAttribute("aria-disabled", "false");
  // jsdom updates scrollLeft but does not dispatch native scroll events.
  await user.click(right);
  expect(grid.scrollLeft).toBe(200);
  expect(left).toHaveAttribute("aria-disabled", "false");
  await user.click(right);
  expect(grid.scrollLeft).toBe(400);
  expect(right).toHaveAttribute("aria-disabled", "true");
  expect(right).toHaveFocus();
  await user.keyboard("{Enter}{ArrowRight}");
  expect(grid.scrollLeft).toBe(400);
  await user.keyboard("{ArrowLeft}");
  expect(right).toHaveFocus();
  expect(grid.scrollLeft).toBe(200);
  expect(right).toHaveAttribute("aria-disabled", "false");
  grid.scrollLeft = 0;
  fireEvent.scroll(grid);
  expect(left).toHaveAttribute("aria-disabled", "true");
  expect(writes).not.toHaveBeenCalled();
});
