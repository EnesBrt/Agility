import { screen, within, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { cleanSearch, searchTasks, uniqueLabels } from "../src/workspace/search";
import type { Filters, SavedView, Task } from "../src/workspace/client";
import {
  button,
  findButton,
  mount,
  now,
  other,
  paused,
  projectId,
  search,
  snapshot,
  third,
} from "./workspace";

const bug: Task = {
  ...other,
  title: "Café timer",
  description: "Restart gracefully",
  labels: ["Release", "UI"],
  priority: "high",
  kind: "bug",
  createdAt: now + 1,
};
const elsewhere = () => ({
  ...snapshot([bug]).projects[0]!,
  id: "studio",
  name: "Atelier",
  code: "AT",
  tasks: [{ ...bug, code: "AT-1" }],
});
const saved: SavedView = {
  id: "todo",
  name: "Open bugs",
  filters: { ...cleanSearch, kind: "bug", status: "open", sort: "priority" },
};

test("search joins terms across confirmed fields, excludes drafts and respects all status boundaries", () => {
  const tasks: Task[] = [
    paused,
    bug,
    { ...third, stage: "done", draft: { ...paused.note!, nextAction: "Unconfirmed" } },
    { ...search, id: "hidden", archived: true },
  ];
  const p = snapshot(tasks).projects[0]!;
  const matches = (part: Partial<Filters>) =>
    searchTasks([p], { ...cleanSearch, ...part }).map((r) => r.task.id);
  expect(matches({ query: "AGILITY  Cafe ui release restart" })).toEqual([bug.id]);
  expect(matches({ query: "Ag-1 offline.RS keyboard" })).toEqual([paused.id]);
  expect(matches({ query: "unconfirmed" })).toEqual([]);
  expect(matches({ status: "open" })).toEqual([paused.id, bug.id]);
  expect(matches({ status: "done" })).toEqual([third.id]);
  expect(matches({ status: "archived" })).toEqual(["hidden"]);
  expect(matches({ status: "planned" })).toEqual([]);
  expect(matches({ kind: "bug", label: "RELEASE", priority: "high", projectId, status: "backlog" })).toEqual([
    bug.id,
  ]);
  expect(matches({ kind: "feature", label: "UI" })).toEqual([]);
  expect(matches({ projectId: "other" })).toEqual([]);
  expect(matches({ sort: "recent" })[0]).toBe(paused.id);
  for (const sort of ["title", "priority", "newest"] as const) expect(matches({ sort })[0]).toEqual(bug.id);
  expect(matches({ sort: "board" })).toEqual([paused.id, bug.id, third.id]);
  expect(p.tasks.map((t) => t.id)).toEqual([paused.id, bug.id, third.id, "hidden"]);
  expect(uniqueLabels([" Release ", "ui", "", "release", "UI", "日本語"])).toEqual([
    "Release",
    "ui",
    "日本語",
  ]);
});

test("Ctrl K searches across projects, remembers combined filters when editing and saves the current view", async () => {
  const before = snapshot([paused], "1", paused.id);
  before.projects.push(elsewhere());
  const view: SavedView = {
    id: "new",
    name: "Desktop",
    filters: {
      ...cleanSearch,
      query: "cafe",
      projectId: "studio",
      label: "Release",
      kind: "bug",
      priority: "high",
      status: "open",
      sort: "newest",
    },
  };
  const writes = vi
    .fn()
    .mockRejectedValueOnce("duplicateView")
    .mockResolvedValueOnce({ ...before, views: [view] });
  const user = mount(before, writes);
  await findButton("Search");
  await user.keyboard("{Control>}k{/Control}");
  const field = screen.getByRole("searchbox");
  expect(field).toHaveFocus();
  await user.type(field, "cafe ");
  for (const [name, value] of [
    ["Project", "studio"],
    ["Status", "open"],
    ["Label", "Release"],
    ["Type", "bug"],
    ["Priority", "high"],
    ["Sort by", "newest"],
  ] as const) {
    await user.selectOptions(screen.getByRole("combobox", { name }), value);
  }
  await user.click(button(/AT-1.*Café timer/));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("AT-1 · Atelier");
  await user.keyboard("{Escape}");
  expect(field).toHaveValue("cafe ");
  await user.click(button("Save view"));
  const input = screen.getByLabelText("View name");
  await user.type(input, "Taken{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("view name is in use");
  await user.clear(input);
  await user.type(input, "Desktop{Enter}");
  expect(await screen.findByLabelText("Saved views")).toHaveValue("new");
  expect(writes.mock.calls[1]?.[1].action).toMatchObject({
    type: "saveView",
    name: "Desktop",
    filters: view.filters,
  });
  await user.click(button("Clear filters"));
  expect(field).toHaveValue("");
  expect(button(/AG-1.*Search/)).toBeVisible();
  await user.selectOptions(screen.getByLabelText("Saved views"), "new");
  expect(field).toHaveValue("cafe");
  expect(screen.getByRole("combobox", { name: "Sort by" })).toHaveValue("newest");
  expect(screen.queryByRole("button", { name: /AG-1/ })).toBeNull();
  expect(writes).toHaveBeenCalledTimes(2);
});

test("saved views recompute after capture, can be renamed and only delete on confirmation", async () => {
  const base = snapshot([bug]);
  const before = { ...base, views: [saved] };
  const all = snapshot([bug, third], "2");
  const updated = { ...saved, name: "All open", filters: { ...saved.filters, kind: null } };
  const writes = vi
    .fn()
    .mockResolvedValueOnce({ ...all, views: [saved] })
    .mockResolvedValueOnce({ ...all, views: [updated] })
    .mockResolvedValueOnce(all);
  const user = mount(before, writes);
  await user.click(await findButton("Search"));
  await user.selectOptions(screen.getByLabelText("Saved views"), saved.id);
  await user.keyboard("{Control>}n{/Control}");
  await user.type(screen.getByLabelText("Title"), third.title + "{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: /AG-3/ })).toBeNull();
  await user.selectOptions(screen.getByRole("combobox", { name: "Type" }), "");
  expect(button(/AG-3/)).toBeVisible();
  await user.click(button("Update view"));
  const field = screen.getByLabelText("View name");
  await user.clear(field);
  await user.type(field, "All open{Enter}");
  expect(await screen.findByText("All open")).toBeInTheDocument();
  expect(writes.mock.calls[1]?.[1].action).toMatchObject({ type: "saveView", ...updated });
  await user.click(button("Delete view"));
  await user.click(button("Cancel"));
  expect(writes).toHaveBeenCalledTimes(2);
  await user.click(button("Delete view"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete view" }));
  expect(await screen.findByText("View deleted.")).toBeVisible();
  expect(writes.mock.calls[2]?.[1].action).toEqual({ type: "removeView", id: saved.id });
  expect(button(/AG-3/)).toBeVisible();
});

test("archived project views stay scoped and label edits can clear the last label", async () => {
  const before = snapshot([bug]);
  before.archivedProjects.push(elsewhere());
  before.views = [{ ...saved, filters: { ...saved.filters, projectId: "studio" } }];
  const writes = vi.fn().mockResolvedValue(snapshot([{ ...bug, labels: [] }], "2"));
  const user = mount(before, writes);
  await user.click(await findButton("Search"));
  await user.selectOptions(screen.getByLabelText("Saved views"), saved.id);
  expect(screen.getByText("This project is archived")).toBeVisible();
  expect(screen.queryByRole("button", { name: /AT-1/ })).toBeNull();
  await user.click(button("Backlog"));
  await user.type(screen.getByRole("searchbox"), "release");
  await user.click(button(/AG-2, Café timer/));
  await user.click(button("Edit task"));
  const field = screen.getByLabelText("Labels (optional)");
  expect(field).toHaveValue("Release, UI");
  await user.clear(field);
  await user.click(button("Save changes"));
  expect(await screen.findByText("No matching tasks")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action.details.labels).toEqual([]);
});
