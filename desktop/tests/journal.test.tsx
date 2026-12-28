import { fireEvent, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { filterJournal, journalRows, type JournalEntry } from "../src/workspace/journal";
import { button, findButton, mount, search, other, paused, projectId, snapshot, now } from "./workspace";

const decision: JournalEntry = {
  id: "entry",
  category: "decision",
  title: "Café storage",
  body: "Try SQLite",
  taskId: search.id,
  createdAt: now,
  updatedAt: now,
};

test("one searchable project timeline reads confirmed sources, omitting drafts and blank sessions", () => {
  const home = snapshot([{ ...paused, draft: { ...paused.note!, lastResult: "Secret draft" } }]);
  const p = home.projects[0]!;
  p.journal.push(decision);
  p.sprints.push({
    id: "s",
    number: 1,
    goal: "Check exports",
    startedAt: now - 3000,
    endedAt: null,
    items: [],
    review: { type: "goal" },
    sessions: [
      { id: "a", loggedAt: now - 1500, note: "" },
      { id: "b", loggedAt: now - 2000, note: "Confirmed session" },
    ],
    assessment: { outcome: null, result: "Draft review", improvement: "" },
  });
  let rows = journalRows(p);
  expect(rows.map((r) => r.category)).toEqual(["decision", "session", "resume"]);
  expect(filterJournal(rows, "Draft", "all")).toHaveLength(0);
  expect(filterJournal(rows, "offline.rs", "all")).toHaveLength(1);
  expect(filterJournal(rows, "AG-1 cafe sqlite", "decision")).toHaveLength(1);
  p.sprints[0]!.sessions = [];
  p.sprints[0]!.endedAt = now;
  p.sprints[0]!.assessment = { outcome: "met", result: "Done", improvement: "Run Linux first" };
  rows = journalRows(p);
  expect(filterJournal(rows, "session", "session")).toHaveLength(0);
  expect(filterJournal(rows, "Linux", "review")).toHaveLength(1);
});

test("create a linked decision, search it by task code and open the source card", async () => {
  const home = snapshot([search, other]);
  const saved = snapshot([search, other], "2");
  saved.projects[0]!.journal = [decision];
  const writes = vi.fn().mockResolvedValue(saved);
  const user = mount(home, writes);
  await user.click(await findButton("Journal"));
  await user.click(button("New entry"));
  await user.type(screen.getByLabelText("Title"), decision.title);
  await user.type(screen.getByLabelText("Details"), decision.body);
  await user.selectOptions(screen.getByLabelText("Linked task"), search.id);
  await user.click(button("Save entry"));
  expect(await screen.findByText(decision.title)).toBeVisible();
  expect(writes.mock.calls[0]?.[1].action).toMatchObject({
    type: "journal",
    projectId,
    action: {
      type: "save",
      entry: { title: decision.title, body: decision.body, taskId: search.id, category: "decision" },
    },
  });
  await user.type(screen.getByLabelText("Search journal"), "AG-1 cafe");
  await user.selectOptions(screen.getByLabelText("Filter journal"), "solution");
  expect(screen.getByText("No matching entries")).toBeVisible();
  await user.click(button("Clear"));
  await user.click(button(/AG-1 · Search/));
  expect(screen.getByRole("dialog")).toHaveTextContent(search.title);
});

test("edit and delete only manual entries with confirmation", async () => {
  const home = snapshot([paused]);
  home.projects[0]!.journal = [decision];
  const writes = vi.fn().mockResolvedValue(home);
  const user = mount(home, writes);
  await findButton("Journal");
  fireEvent.keyDown(document, { key: "8", code: "Digit8", ctrlKey: true });
  await user.click(await findButton("Edit Café storage"));
  await user.selectOptions(screen.getByLabelText("Entry type"), "lesson");
  await user.click(button("Save changes"));
  expect(writes.mock.calls[0]?.[1].action.action).toMatchObject({
    id: decision.id,
    entry: { category: "lesson" },
  });
  await user.click(await findButton("Delete Café storage"));
  await user.click(button("Cancel"));
  expect(writes).toHaveBeenCalledTimes(1);
  await user.click(button("Delete Café storage"));
  await user.click(button("Delete entry"));
  expect(writes.mock.calls[1]?.[1].action.action).toEqual({ type: "remove", id: decision.id });
});
