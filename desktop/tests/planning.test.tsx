import { screen, within, waitFor } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import { button, findButton, mount, other, projectId, search, snapshot, third } from "./workspace";
import type { Task } from "../src/workspace/client";
import { emptyPlan, estimateText, readCriteria } from "../src/workspace/planning";

const epic: Task = { ...search, title: "Access", plan: { ...emptyPlan, level: "epic" } };
const story: Task = {
  ...other,
  title: "Use the keyboard",
  kind: "feature",
  plan: {
    ...emptyPlan,
    level: "story",
    parentId: epic.id,
    estimateMinutes: 95,
    criteria: [
      { description: "Open with Enter", met: false },
      { description: "Close with Escape", met: false },
    ],
  },
};
const sub: Task = {
  ...third,
  title: "Test Escape",
  stage: "done",
  plan: { ...emptyPlan, level: "subtask", parentId: story.id },
};

test("a new epic is optional and can be created with an independent estimate and criteria", async () => {
  const writes = vi.fn().mockResolvedValue(snapshot([epic], "2"));
  const user = mount(snapshot([]), writes);
  await user.click(await findButton("New task"));
  await user.type(screen.getByLabelText("Title"), epic.title);
  const expand = button(/Planning · hierarchy/);
  expect(expand).toHaveAttribute("aria-expanded", "false");
  await user.click(expand);
  await user.selectOptions(screen.getByLabelText("Level"), "epic");
  await user.type(screen.getByLabelText("Estimate (minutes)"), "60");
  await user.type(screen.getByLabelText("Acceptance criteria"), "Works on Mac{Enter}Works offline");
  await user.click(button("Create task"));
  expect(writes.mock.calls[0]?.[1].action.details.plan).toEqual({
    level: "epic",
    parentId: null,
    estimateMinutes: 60,
    criteria: [
      { description: "Works on Mac", met: false },
      { description: "Works offline", met: false },
    ],
  });
  expect(estimateText(60)).toBe("1h");
  expect(estimateText(95)).toBe("1h 35m");
  expect(estimateText(45)).toBe("45m");
});

test("add a story in context, open it from its epic and return to the same parent on cancel", async () => {
  const writes = vi.fn().mockResolvedValue(snapshot([epic, story], "2"));
  const user = mount(snapshot([epic]), writes);
  await user.click(await findButton("Board"));
  await user.click(button(/AG-1, Access/));
  await user.click(button("Add story"));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("New user story");
  expect(screen.getByLabelText("Level")).toHaveValue("story");
  expect(screen.getByLabelText("Parent epic (optional)")).toHaveValue(epic.id);
  await user.type(screen.getByLabelText("Title"), story.title);
  await user.type(screen.getByLabelText("Estimate (minutes)"), "95");
  await user.type(screen.getByLabelText("Acceptance criteria"), "Open with Enter{Enter}Close with Escape");
  await user.click(button("Create task"));
  expect(await screen.findByText("User stories · 0 of 1 done")).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action).toMatchObject({
    type: "add",
    projectId,
    details: { plan: story.plan },
  });
  await user.click(button(/AG-2 · Use the keyboard/));
  expect(within(screen.getByRole("dialog")).getByText(/User story · 1h 35m · 0\/2 accepted/)).toBeVisible();
  await user.click(button("Add subtask"));
  expect(screen.getByLabelText("Parent task or story")).toHaveValue(story.id);
  expect(screen.queryByRole("option", { name: /AG-1 · Access/ })).toBeNull();
  await user.click(button("Cancel"));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("AG-2 · Agility");
  await user.click(button(/Parent · AG-1/));
  await user.click(button("Edit task"));
  expect(screen.getByRole("option", { name: "Task" })).toBeDisabled();
  expect(writes).toHaveBeenCalledTimes(1);
});

test("accepting a criterion updates that result while completed and archived children remain independent", async () => {
  const hidden = { ...sub, id: "archived", code: "AG-4", title: "Old check", archived: true };
  const before = snapshot([epic, story, sub, hidden]);
  const next = {
    ...story,
    plan: {
      ...story.plan,
      criteria: story.plan.criteria.map((item, index) => ({ ...item, met: index === 0 })),
    },
  };
  const writes = vi.fn().mockResolvedValue(snapshot([epic, next, sub, hidden], "2"));
  const user = mount(before, writes);
  await user.click(await findButton("Backlog"));
  await user.click(button(/AG-2, Use the keyboard/));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByText("Subtasks · 1 of 1 done · 1 archived")).toBeVisible();
  await user.click(sheet.getByLabelText("Open with Enter"));
  await waitFor(() => expect(sheet.getByLabelText("Open with Enter")).toBeChecked());
  expect(sheet.getByLabelText("Close with Escape")).not.toBeChecked();
  expect(sheet.getByText(/1\/2 accepted/)).toBeVisible();
  expect(sheet.getByText("Backlog")).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]?.[1].action).toEqual({
    type: "setCriterion",
    id: story.id,
    index: 0,
    met: true,
  });
  expect(readCriteria("Close with Tab\nOpen with Enter \n\n", next.plan.criteria)).toEqual([
    { description: "Close with Tab", met: false },
    { description: "Open with Enter", met: true },
  ]);
  await user.keyboard("{Escape}");
  await user.type(screen.getByRole("searchbox"), "user story Escape");
  expect(button(/AG-2, Use the keyboard/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /AG-1, Access/ })).toBeNull();
});
