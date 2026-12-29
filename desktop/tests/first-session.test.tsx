import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { version } from "../package.json";
import { firstTask } from "../src/workspace/view";
import {
  button,
  findButton,
  focused,
  mount,
  now,
  other,
  paused,
  search,
  session,
  snapshot,
} from "./workspace";

test("the first task can be started directly and keeps Home in view", async () => {
  const empty = snapshot([]);
  empty.projects[0]!.goal = "";
  const work = { ...focused, note: null };
  const writes = vi
    .fn()
    .mockResolvedValueOnce(snapshot([search], "2"))
    .mockResolvedValueOnce(snapshot([work], "3", work.id, work.id));
  const user = mount(empty, writes);
  await user.click(await findButton("Create task"));
  await user.type(screen.getByLabelText("Title"), search.title);
  await user.click(button("Create task"));
  const start = await findButton("Start task");
  const heading = () => screen.getByRole("heading", { name: search.title });
  await waitFor(() => expect(heading()).toHaveFocus());
  expect(screen.getByText("First task")).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
  await user.click(start);
  expect(await findButton("Pause task")).toBeVisible();
  await waitFor(() => expect(heading()).toHaveFocus());
  expect(screen.getByText(/Pause and save your next action/)).toBeVisible();
  expect(writes.mock.calls[1]?.[1]).toMatchObject({
    action: { type: "move", id: search.id, stage: "in_progress" },
  });
  expect(writes).toHaveBeenCalledTimes(2);
});

test("only one unstarted open card is eligible and normal start warnings still apply", async () => {
  for (const tasks of [
    [],
    [paused],
    [search, other],
    [{ ...search, archived: true }],
    [{ ...search, stage: "done" as const }],
    [{ ...search, lastActiveAt: now }],
  ]) {
    expect(firstTask(snapshot(tasks).projects[0]!)).toBeUndefined();
  }
  const blocked = { ...search, links: { ...search.links, reason: "Test device offline" } };
  const writes = vi.fn().mockRejectedValue("blockedTask");
  const user = mount(snapshot([blocked]), writes);
  await user.click(await findButton("Start task"));
  expect(await screen.findByRole("dialog", { name: "Continue with blocked work?" })).toBeVisible();
  await user.click(button("Go back"));
  expect(await findButton("Start task")).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(1);
});

test("the offline guides disclose the installed version and never write workspace data", async () => {
  const writes = vi.fn();
  const user = mount(snapshot([search]), writes);
  await user.click(await findButton("Settings"));
  expect(screen.getByText("Agility " + version)).toBeVisible();
  await user.click(screen.getByText("Getting started"));
  expect(screen.getByText(/Write a specific step/)).toBeVisible();
  await user.click(screen.getByText("Updating or changing computers"));
  expect(screen.getByText(/Quit Agility before installing/)).toBeVisible();
  expect(writes).not.toHaveBeenCalled();
});

test("continuous typing checkpoints the current draft and an idle save cancels its deadline", async () => {
  const writes = vi.fn((cmd: string, _payload: unknown) => {
    if (cmd === "begin_note_edit") return "editor-token";
    if (cmd === "save_draft") return { session, revision: "2" };
    throw Error(cmd);
  });
  const user = mount(snapshot([focused], "1", focused.id, focused.id), writes);
  await user.click(await findButton("Pause task"));
  const field = await screen.findByLabelText("Next action");
  const saves = () => writes.mock.calls.filter(([cmd]) => cmd === "save_draft");
  vi.useFakeTimers();
  const tick = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  try {
    for (let i = 0; i < 5; i++) {
      fireEvent.change(field, { target: { value: "Still typing " + i } });
      expect(saves()).toHaveLength(0);
      await tick(400);
    }
    expect(saves()).toHaveLength(1);
    expect(saves()[0]![1]).toMatchObject({ fields: { nextAction: "Still typing 4" } });
    fireEvent.change(field, { target: { value: "Check the offline export" } });
    await tick(500);
    expect(saves()).toHaveLength(2);
    expect(saves()[1]![1]).toMatchObject({ fields: { nextAction: "Check the offline export" } });
    await tick(2500);
    expect(saves()).toHaveLength(2);
    expect(screen.getByText("Draft saved locally")).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});
