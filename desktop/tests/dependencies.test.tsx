import { screen, waitFor, within } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import type { Task } from "../src/workspace/client";
import { becomesAvailable, wouldCycle } from "../src/workspace/dependencies";
import { button, findButton, mount, other, paused, search, snapshot, third } from "./workspace";

const waiting: Task = { ...other, links: { ...other.links, dependsOn: [search.id] } };
const manual: Task = {
  ...third,
  links: { dependsOn: [other.id], reason: "Device unavailable", unblock: "Ask the lab" },
};

test("show dependency chains in both directions and prevent cycles in the picker", async () => {
  const before = snapshot([search, waiting, manual]);
  const project = before.projects[0]!;
  expect(wouldCycle(project, search)).toEqual(new Set([search.id, other.id, third.id]));
  expect(becomesAvailable(project, search)).toEqual([waiting]);
  expect(becomesAvailable(project, waiting)).toEqual([]);
  const writes = vi.fn();
  const user = mount(before, writes);
  await user.click(await findButton("Board"));
  expect(button(/AG-2, Export/)).toHaveTextContent("Blocked · AG-1 · Search");
  expect(button(/AG-3, Search shortcuts/)).toHaveTextContent("Blocked · Device unavailable +1");
  await user.click(button(/AG-1, Search/));
  await user.click(button(/AG-2 · Export.*Ready after this/));
  expect(screen.getByText("Other blockers")).toBeVisible();
  await user.click(button(/AG-1 · Search.*Backlog/));
  await user.click(button("Dependencies and blockers"));
  expect(button(/AG-3 · Search shortcuts.*Would create a cycle/)).toBeDisabled();
  expect(button(/AG-2 · Export.*Would create a cycle/)).toBeDisabled();
  await user.click(button("Cancel"));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("AG-1 · Agility");
  expect(writes).not.toHaveBeenCalled();
});

test("save a manual blocker alongside a dependency and clear only the manual reason", async () => {
  const before = snapshot([search, other, third]);
  const blocked = snapshot([search, other, manual], "2");
  const after = snapshot(
    [search, other, { ...third, links: { ...third.links, dependsOn: [other.id] } }],
    "3",
  );
  const writes = vi
    .fn()
    .mockRejectedValueOnce("full")
    .mockResolvedValueOnce(blocked)
    .mockResolvedValueOnce(after);
  const user = mount(before, writes);
  await user.click(await findButton("Backlog"));
  await user.click(button(/AG-3, Search shortcuts/));
  await user.click(button("Dependencies and blockers"));
  await user.type(screen.getByLabelText("Find a prerequisite"), "export");
  await user.click(button(/AG-2 · Export/));
  await user.type(screen.getByLabelText("What will unblock it?"), manual.links.unblock);
  expect(button("Save links")).toBeDisabled();
  await user.type(screen.getByLabelText("Reason (optional)"), manual.links.reason);
  await user.click(button("Save links"));
  expect(await screen.findByRole("alert")).toHaveTextContent("disk is full");
  expect(button("Unlink AG-2")).toBeVisible();
  await user.click(button("Retry"));
  const info = within(await screen.findByRole("region", { name: "Linked work" }));
  expect(info.getByText("Device unavailable")).toBeVisible();
  expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
  expect(writes.mock.calls[0]?.[1].action).toEqual({ type: "setLinks", id: third.id, links: manual.links });
  await user.click(button("Dependencies and blockers"));
  await user.click(button("Clear manual blocker"));
  await user.click(button("Save links"));
  await waitFor(() => expect(screen.queryByText("Device unavailable")).toBeNull());
  expect(button(/AG-2 · Export.*Backlog/)).toBeVisible();
  expect(writes.mock.calls[2]?.[1].action.links).toEqual({ dependsOn: [other.id], reason: "", unblock: "" });
});

test("resume warns about blockers before switching focus and cancellation preserves the existing task", async () => {
  const a = { ...paused, links: { ...paused.links, dependsOn: [other.id] } };
  const b = { ...other, stage: "testing" as const };
  const before = snapshot([a, b], "1", a.id, b.id);
  const after = snapshot([a, b], "2", a.id, a.id);
  const writes = vi
    .fn()
    .mockRejectedValueOnce("blockedTask")
    .mockRejectedValueOnce("blockedTask")
    .mockRejectedValueOnce("focusConflict")
    .mockResolvedValueOnce(after);
  const user = mount(before, writes);
  const go = await findButton("Resume task");
  expect(screen.getAllByText("Blocked · AG-2 · Export").length).toBeGreaterThan(0);
  await user.click(go);
  await user.click(await findButton("Go back"));
  expect(writes).toHaveBeenCalledTimes(1);
  expect(go).toBeVisible();
  await user.click(go);
  await user.click(await findButton("Proceed anyway"));
  await user.click(await findButton("Switch tasks"));
  expect(await screen.findByRole("dialog", { name: "AG-1 · Agility" })).toBeVisible();
  expect(writes.mock.calls[3]?.[1].action).toEqual({
    type: "resume",
    id: a.id,
    proceedBlocked: true,
    confirmFocus: b.id,
  });
});

test("saved availability filters respond to a completed prerequisite without moving unrelated work", async () => {
  const before = snapshot([search, waiting, manual]);
  const after = snapshot([waiting, manual, { ...search, stage: "done" }], "2");
  const writes = vi.fn().mockResolvedValueOnce(after);
  const user = mount(before, writes);
  await user.click(await findButton("Search"));
  await user.selectOptions(screen.getByRole("combobox", { name: "Availability" }), "blocked");
  expect(button(/AG-2 Export|AG-2, Export/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^AG-1/ })).toBeNull();
  await user.selectOptions(screen.getByRole("combobox", { name: "Availability" }), "available");
  expect(screen.queryByRole("button", { name: /^AG-2/ })).toBeNull();
  button(/^AG-1/).focus();
  await user.keyboard("m");
  await user.selectOptions(screen.getByRole("combobox", { name: "Column" }), "done");
  await user.click(button("Move task"));
  expect(await screen.findByText(/Now available · AG-2/)).toBeVisible();
  expect(button(/^AG-2/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^AG-3/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^AG-1/ })).toBeNull();
  expect(writes).toHaveBeenCalledTimes(1);
});
