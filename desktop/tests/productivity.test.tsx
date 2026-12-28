import { screen, waitFor, within } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import { button, findButton, mount, snapshot, focused, other, paused, projectId, search } from "./workspace";

test("quick capture leaves an in-progress checklist edit intact, including after a failed save", async () => {
  const before = snapshot([focused], "1", focused.id, focused.id);
  const after = snapshot([other, focused], "2", focused.id, focused.id);
  const writes = vi.fn().mockRejectedValueOnce("full").mockResolvedValueOnce(after);
  const user = mount(before, writes);
  await user.click(await findButton("Open task AG-1"));
  await user.click(button("Add check"));
  await user.type(screen.getByLabelText("New check"), "Try on Windows");
  await user.keyboard("{Control>}n{/Control}");
  const capture = within(await screen.findByRole("dialog", { name: "Quick capture" }));
  const title = capture.getByLabelText("Title");
  await user.type(title, "Expo{Enter}");
  expect(await capture.findByRole("alert")).toHaveTextContent("disk is full");
  expect(title).toHaveValue("Expo");
  await user.type(title, "rt{Enter}");
  expect(await screen.findByText("AG-2 added to Backlog.")).toBeVisible();
  expect(screen.getByLabelText("New check")).toHaveValue("Try on Windows");
  expect(screen.getByRole("dialog")).toHaveAccessibleName("AG-1 · Agility");
  expect(writes.mock.calls[1]?.[1].action.details.title).toBe("Export");
  expect(writes.mock.calls[1]?.[1].change.operationId).not.toBe(writes.mock.calls[0]?.[1].change.operationId);
  expect(writes).toHaveBeenCalledTimes(2);
});

test("capture to another project keeps the current project and saved next action on Home", async () => {
  const before = snapshot([paused], "1", paused.id);
  const elsewhere = {
    ...before.projects[0]!,
    id: "second",
    code: "BO",
    name: "Bookmarks",
    resumeId: null,
    tasks: [],
    openCount: 0,
  };
  before.projects.push(elsewhere);
  const after = snapshot([paused], "2", paused.id);
  after.projects.push({ ...elsewhere, tasks: [{ ...other, code: "BO-1" }], openCount: 1 });
  const writes = vi.fn().mockResolvedValue(after);
  const user = mount(before, writes);
  const trigger = await findButton("Quick capture");
  await user.click(trigger);
  await user.selectOptions(screen.getByLabelText("Project"), "second");
  await user.type(screen.getByLabelText("Title"), "Export{Enter}");
  expect(await screen.findByText("BO-1 added to Backlog.")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action).toMatchObject({ type: "add", projectId: "second" });
  expect(button("Resume task")).toBeVisible();
  expect(screen.getByText("Try keyboard ordering")).toBeVisible();
  expect(button(/Switch project, current project Agility/)).toBeVisible();
  await waitFor(() => expect(trigger).toHaveFocus());
});

test("quick capture preserves the current filter and Cancel preserves a partially written task", async () => {
  const writes = vi.fn().mockResolvedValue(snapshot([search, other], "2"));
  const user = mount(snapshot([search]), writes);
  await user.click(await findButton("Backlog"));
  const field = screen.getByRole("searchbox");
  await user.type(field, "Search?");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.keyboard("{Backspace}{Control>}n{/Control}");
  await user.type(screen.getByLabelText("Title"), "Export{Enter}");
  await waitFor(() => expect(field).toHaveFocus());
  expect(field).toHaveValue("Search");
  expect(screen.queryByRole("button", { name: /AG-2, Export/ })).toBeNull();
  expect(writes.mock.calls[0]?.[1].action.projectId).toBe(projectId);
  await user.click(button("New task"));
  await user.type(screen.getByLabelText("Title"), "Keep this title");
  await user.keyboard("{Control>}n{/Control}");
  expect(screen.getByLabelText("Title")).toHaveValue("Keep this title");
  await user.keyboard("{Escape}");
  expect(writes).toHaveBeenCalledTimes(1);
});

test("the shortcut guide and section keys work without changing data or stealing letters from an input", async () => {
  const writes = vi.fn();
  const user = mount(snapshot([paused], "1", paused.id), writes);
  await findButton("Keyboard shortcuts");
  await user.keyboard("?");
  expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveTextContent("Quick capture");
  await user.keyboard("{Escape}{Control>}4{/Control}");
  expect(button("Board")).toHaveAttribute("aria-current", "page");
  await user.keyboard("{Control>}1{/Control}");
  expect(button("Home")).toHaveAttribute("aria-current", "page");
  await user.click(button("Open task AG-1"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Quick capture" }));
  await user.type(screen.getByLabelText("Title"), "Unsaved idea?");
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toHaveAccessibleName("AG-1 · Agility");
  expect(writes).not.toHaveBeenCalled();
});
