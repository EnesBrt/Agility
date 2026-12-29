import { fireEvent, screen, within } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import type { Task } from "../src/workspace/client";
import { journalRows } from "../src/workspace/journal";
import { suggestions } from "../src/workspace/suggestions";
import type { Retrospective } from "../src/workspace/retrospectives";
import {
  button,
  findButton,
  projectId,
  paused,
  search,
  other,
  third,
  snapshot,
  mount,
  now,
} from "./workspace";

const estimated = (task: Task, minutes: number): Task => ({
  ...task,
  plan: { ...task.plan, estimateMinutes: minutes },
});
const draft: Retrospective = {
  id: "r",
  sprintId: null,
  completedAt: null,
  previous: "Try short sessions",
  outcome: null,
  worked: "Daily tests",
  friction: "",
  improvement: "",
};

test("a draft can be saved even with no next action and is absent from journal until finished", async () => {
  const h = snapshot([search]);
  const result = structuredClone(h);
  result.projects[0]!.retrospectives = [{ ...draft, previous: "" }];
  const saves = vi.fn().mockRejectedValueOnce("busy").mockResolvedValue(result);
  const user = mount(h, saves);
  await user.click(await findButton("Insights"));
  await user.click(button("Retrospectives"));
  await user.click(button("New retrospective"));
  await user.type(screen.getByLabelText("What worked?"), draft.worked);
  expect(button("Finish retrospective")).toBeDisabled();
  await user.click(button("Save draft"));
  await user.click(await findButton("Retry"));
  expect(await findButton("Continue retrospective")).toBeEnabled();
  expect(saves.mock.calls[0]).toEqual(saves.mock.calls[1]);
  expect(saves.mock.calls[0]?.[1].action).toMatchObject({
    type: "retro",
    projectId,
    action: { type: "save", finish: false, reflection: { worked: draft.worked } },
  });
  expect(journalRows(result.projects[0]!)).toHaveLength(0);
  await user.click(button("Discard draft"));
  await user.click(button("Cancel"));
  expect(saves).toHaveBeenCalledTimes(2);
});

test("revisit the previous improvement before completing and searching the reflection", async () => {
  const h = snapshot([]);
  h.projects[0]!.retrospectives = [draft];
  const result = structuredClone(h);
  result.projects[0]!.retrospectives = [
    { ...draft, completedAt: now, improvement: "Check recovery", outcome: "mixed" },
  ];
  const saves = vi.fn().mockResolvedValue(result);
  const user = mount(h, saves);
  await user.click(await findButton("Insights"));
  await user.click(button("Retrospectives"));
  await user.click(button("Continue retrospective"));
  expect(screen.getByLabelText("What worked?")).toHaveValue(draft.worked);
  await user.type(screen.getByLabelText("One improvement to try next"), "Check recovery");
  expect(button("Finish retrospective")).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("How did it go?"), "mixed");
  await user.click(button("Finish retrospective"));
  expect(saves.mock.calls[0]?.[1].action.action).toMatchObject({
    id: "r",
    finish: true,
    reflection: { outcome: "mixed", improvement: "Check recovery" },
  });
  await user.click(await findButton("Journal"));
  await user.selectOptions(screen.getByLabelText("Filter journal"), "retro");
  await user.type(screen.getByLabelText("Search journal"), "short recovery");
  expect(screen.getByText(/Mixed results/)).toHaveTextContent("Check recovery");
});

test("recommendations exclude manual blocks, dependencies, archived and completed work and separate unknown estimates", () => {
  const manual = { ...estimated(other, 10), links: { ...other.links, reason: "Waiting" } };
  const dependent = { ...estimated(third, 5), links: { ...third.links, dependsOn: [manual.id] } };
  const rows = [
    manual,
    dependent,
    estimated(paused, 25),
    { ...other, id: "unestimated" },
    { ...estimated(search, 5), archived: true, id: "archive" },
    { ...estimated(search, 5), stage: "done" as const, id: "done" },
  ];
  const p = snapshot(rows, "1", paused.id).projects[0]!;
  expect(suggestions(p, 20)).toMatchObject({
    blocked: 2,
    open: 4,
    fit: [],
    unknown: [{ task: { id: "unestimated" } }],
  });
  const report = suggestions(p, 25);
  expect(report.fit.map((r) => r.task.id)).toEqual([paused.id]);
  expect(report.fit[0]!.reasons.join(" ")).toMatch(/25m.*recent work/);
});

test("a time budget lets you inspect alternatives without starting or moving a task", async () => {
  const h = snapshot([estimated(paused, 20), estimated(other, 15), third], "1", paused.id);
  const writes = vi.fn();
  const user = mount(h, writes);
  await user.click(await findButton("Suggest a task"));
  const panel = within(screen.getByRole("dialog"));
  expect(panel.getByText(paused.title)).toBeVisible();
  await user.click(button("Another suggestion"));
  expect(panel.getByText(other.title)).toBeVisible();
  fireEvent.change(panel.getByLabelText("Minutes available"), { target: { value: "0" } });
  expect(panel.getByRole("alert")).toBeVisible();
  await user.click(button("15 min"));
  expect(panel.queryByText(paused.title)).toBeNull();
  await user.click(button("Show unestimated tasks (1)"));
  expect(panel.getByText(/No estimate yet/)).toBeVisible();
  await user.click(button("Back to estimated tasks"));
  await user.click(button("View task"));
  expect(screen.getByRole("dialog")).toHaveTextContent("AG-2");
  expect(writes).not.toHaveBeenCalled();
});
