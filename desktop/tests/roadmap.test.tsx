import { fireEvent, screen, within } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import type { ProductVersion } from "../src/workspace/roadmap";
import { button, findButton, mount, search, other, projectId, snapshot } from "./workspace";

export function beta(): ProductVersion {
  return {
    id: "beta",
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
