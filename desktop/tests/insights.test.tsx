import { fireEvent, screen } from "@testing-library/react";
import { test, expect, vi } from "vitest";
import type { Sprint } from "../src/workspace/client";
import { cycleText, insights } from "../src/workspace/insights";
import { button, findButton, search, other, third, snapshot, day, mount, now } from "./workspace";

const today = new Date(2026, 2, 30, 13);
const noon = today.getTime();
const sprint: Sprint = {
  id: "s",
  number: 1,
  goal: "Ship",
  startedAt: noon - day * 8,
  endedAt: noon - 5,
  assessment: null,
  review: { type: "goal" },
  items: [
    { taskId: search.id, titleAtEnd: "Frozen", stageAtEnd: "done", optional: false },
    { taskId: other.id, titleAtEnd: "Later", stageAtEnd: "backlog", optional: true },
  ],
  sessions: [
    { id: "one", loggedAt: noon - 200, note: "" },
    { id: "two", loggedAt: noon - 100, note: "" },
    { id: "old", loggedAt: noon - day * 8, note: "Old" },
  ],
};

test("elapsed cycles include holidays while recorded work counts only explicit sessions", () => {
  const project = snapshot([search, other, third]).projects[0]!;
  project.trackingSince = noon - day * 3;
  project.sprints = [sprint];
  project.cycles = [
    { taskId: search.id, startedAt: noon - day * 15, completedAt: noon - day },
    { taskId: other.id, startedAt: noon - day * 2, completedAt: noon },
    { taskId: other.id, startedAt: null, completedAt: noon },
    { taskId: third.id, startedAt: noon, completedAt: noon - 1000 },
    { taskId: third.id, startedAt: noon, completedAt: null },
    { taskId: search.id, startedAt: noon - day * 11, completedAt: noon - day * 8 },
  ];
  const report = insights(project, 7, today);
  expect(report).toMatchObject({ sessions: 2, sessionDays: 1, completions: 4, measured: 2, median: day * 8 });
  expect(report.sprints[0]).toMatchObject({ done: 1, total: 1, finished: 1 });
  expect(report.buckets[0]!.tracked).toBe(false);
  expect(report.buckets.at(-1)!.changes).toHaveLength(3);
  expect(report.buckets.map((b) => new Date(b.start).getHours())).toEqual(Array(7).fill(0));
  expect(insights(project, 28, today).sessions).toBe(3);
  expect(cycleText(report.median)).toBe("8d");
  expect(cycleText(null)).toBe("—");
});

test("inspect blockers and debt, switch reporting windows and see a completion breakdown", async () => {
  const home = snapshot([
    { ...search, stage: "done" },
    {
      ...other,
      labels: ["tech-debt"],
      links: { reason: "Waiting for device", dependsOn: [], unblock: "Ask in lab" },
    },
    { ...third, labels: ["debt"], archived: true },
  ]);
  const project = home.projects[0]!;
  project.trackingSince = now - 50 * day;
  project.cycles = [{ taskId: search.id, startedAt: now - day * 3, completedAt: now }];
  const user = mount(home, vi.fn());
  await findButton("Insights");
  fireEvent.keyDown(document, { key: "9", code: "Digit9", ctrlKey: true });
  await user.click(await findButton("7 days"));
  expect(screen.getByText("3d")).toBeVisible();
  expect(screen.getByText(/Waiting for device/)).toBeVisible();
  await user.click(button("Technical debt · 1"));
  expect(screen.queryByText(/Waiting for device/)).toBeNull();
  await user.click(button("84 days"));
  expect(screen.getByText("Completions in 84 days")).toBeVisible();
  await user.click(button(/AG-2 · Export/));
  expect(screen.getByRole("dialog")).toHaveTextContent("Waiting for device");
});

test("the technical debt toggle preserves other labels and works on a new task", async () => {
  const home = snapshot([search]);
  const writes = vi.fn().mockResolvedValue(home);
  const user = mount(home, writes);
  await user.click(await findButton("Board"));
  await user.click(button("New task"));
  const fields = screen.getByRole("dialog").querySelectorAll("input");
  fireEvent.change(fields[0]!, { target: { value: "Repair the importer" } });
  const labels = screen.getByLabelText("Labels (optional)");
  await user.type(labels, "api");
  await user.click(screen.getByLabelText("Technical debt"));
  expect(labels).toHaveValue("api, debt");
  await user.click(screen.getByLabelText("Technical debt"));
  expect(labels).toHaveValue("api");
});
