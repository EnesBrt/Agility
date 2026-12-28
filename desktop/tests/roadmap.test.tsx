import { fireEvent, screen, within } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import type { ProductVersion } from "../src/workspace/roadmap";
import { button, findButton, mount, search, other, projectId, snapshot } from "./workspace";

export function beta(): ProductVersion {
  return {
    id: "beta",
    release: { review: null, shipment: null, warnings: [] },
    name: "Beta",
    goals: ["Ship offline"],
    target: null,
    milestones: [{ name: "Device test", done: true }],
    scope: [{ taskId: search.id, required: false }],
  };
}

test("create a roadmap with goals, optional scope and milestones, retaining edits on retry", async () => {
  const home = snapshot([search, other]);
  const result = snapshot([search, other], "2");
  const created = beta();
  result.projects[0]!.versions = [created];
  const writes = vi.fn().mockRejectedValueOnce("busy").mockResolvedValue(result);
  const user = mount(home, writes);
  await user.click(await findButton("Roadmap"));
  await user.click(button("New version"));
  await user.type(screen.getByLabelText("Version name"), "Beta");
  await user.type(screen.getByLabelText("Goals"), "Ship offline");
  await user.click(button("Add milestone"));
  await user.type(screen.getByLabelText("Milestone 1"), "Device test");
  await user.click(screen.getByLabelText("Complete milestone 1"));
  await user.click(screen.getByLabelText("Include AG-1"));
  await user.click(screen.getByLabelText("Require AG-1"));
  await user.type(screen.getByRole("searchbox"), "Export");
  expect(screen.queryByLabelText("Include AG-1")).toBeNull();
  await user.click(button("Create version"));
  await user.click(await findButton("Retry"));
  expect(await screen.findByRole("heading", { name: "Beta" })).toBeVisible();
  expect(writes.mock.calls[1]).toEqual(writes.mock.calls[0]);
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "roadmap",
    projectId,
    action: {
      type: "save",
      plan: {
        name: created.name,
        target: null,
        goals: created.goals,
        milestones: created.milestones,
        scope: created.scope,
      },
    },
  });
});

test("moving work changes only version ownership and removing a plan needs confirmation", async () => {
  const home = snapshot([search, other]);
  const future = { ...beta(), id: "later", name: "Launch", scope: [] };
  home.projects[0]!.versions = [beta(), future];
  const writes = vi.fn().mockResolvedValue(home);
  const user = mount(home, writes);
  await findButton("Roadmap");
  fireEvent.keyDown(document, { code: "Digit7", key: "7", ctrlKey: true });
  await user.click(await findButton("Move AG-1 to another version"));
  expect(screen.getByRole("combobox")).toHaveValue("later");
  await user.click(button("Move task"));
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "roadmap",
    projectId,
    action: { type: "move", id: "beta", taskId: search.id, destination: "later" },
  });
  await user.click(await findButton("Remove version"));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(writes).toHaveBeenCalledTimes(1);
  await user.click(button(/Launch/));
  await user.click(button("Edit version"));
  expect(screen.queryByLabelText("Include AG-1")).toBeNull();
  await user.clear(screen.getByLabelText("Version name"));
  await user.type(screen.getByLabelText("Version name"), "BETA");
  expect(button("Save version")).toBeDisabled();
});
test("review risks and checks, select the changelog and explicitly confirm before recording", async () => {
  const home = snapshot([
    { ...search, title: "New [search]", kind: "feature", stage: "done" },
    { ...other, stage: "done" },
  ]);
  const v = beta();
  v.release.warnings = ["AG-1 · Skipped check · Try offline"];
  v.scope.push({ taskId: other.id, required: true });
  home.projects[0]!.versions = [v];
  const writes = vi.fn().mockResolvedValue(home);
  const user = mount(home, writes);
  await user.click(await findButton("Roadmap"));
  await user.click(button("Review release"));
  expect(button("Record release")).toBeDisabled();
  await user.click(screen.getByLabelText("I accept the outstanding risks"));
  await user.click(button("Add check"));
  await user.type(screen.getByLabelText("Release check 1"), "Try upgrade");
  await user.selectOptions(screen.getByLabelText("Result 1"), "failed");
  expect(button("Record release")).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Result 1"), "passed");
  await user.click(screen.getByLabelText("Mention AG-2"));
  await user.type(screen.getByLabelText("Summary"), "Launch");
  const log = screen.getByLabelText<HTMLTextAreaElement>("Markdown changelog").value;
  expect(log).toContain("### Features");
  expect(log).toContain("AG-1");
  expect(log).not.toMatch(/AG-2|Skipped check/);
  await user.click(button("Record release"));
  expect(writes).not.toHaveBeenCalled();
  await user.click(button("Back to review"));
  expect(screen.getByLabelText("Mention AG-2")).not.toBeChecked();
  await user.click(button("Record release"));
  await user.click(button("Confirm release"));
  expect(writes.mock.calls[0]?.[1].action.action).toMatchObject({
    id: "beta",
    type: "review",
    ship: true,
    acknowledge: true,
    review: { summary: "Launch", omitted: [other.id], checks: [{ label: "Try upgrade", status: "passed" }] },
  });
});

test("a shipped version keeps its frozen changelog and is absent from move destinations", async () => {
  const home = snapshot([search, other]);
  const completed = {
    ...beta(),
    id: "1",
    name: "Stable",
    scope: [],
    release: {
      review: { date: "2026-12-20", summary: "Shipped", risks: "Known issue", checks: [], omitted: [] },
      shipment: {
        changes: [
          { code: other.code, taskId: other.id, title: "Original title", kind: other.kind, required: true },
        ],
        sprints: [],
      },
      warnings: [],
    },
  };
  home.projects[0]!.versions = [beta(), completed];
  const user = mount(home, vi.fn());
  await user.click(await findButton("Roadmap"));
  await user.click(button("Move AG-1 to another version"));
  expect(screen.queryByRole("option", { name: "Stable" })).toBeNull();
  await user.click(button("Cancel"));
  await user.click(button(/Stable/));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Markdown changelog").value).toContain("Original title");
  expect(screen.queryByRole("button", { name: "Edit version" })).toBeNull();
  expect(screen.getByText("Known issue")).toBeVisible();
});
