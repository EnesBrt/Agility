import { describe, expect, it } from "vitest";
import { sampleWorkspace } from "../src/sample";
import {
  active,
  age,
  beginsFocus,
  change,
  column,
  emptyDetails,
  emptyNote,
  findTask,
  nextId,
  openCount,
  projectCode,
  stages,
  suggestion,
  type Stage,
  type Workspace,
} from "../src/workspace";

const now = Date.UTC(2026, 11, 27, 12);
const seed = () => sampleWorkspace(now);
const ids = (w: Workspace, stage: Stage) => column(w.projects[0], stage).map((t) => t.id);
const note = { result: "Keyboard order saves", next: "Check a clean launch", reference: "test:board" };

describe("Project and backlog identity", () => {
  it("starts empty, rejects blank names and trims valid input", () => {
    const empty = { projects: [] };
    const add = { kind: "project", id: "AG", name: " ", goal: "" } as const;
    expect(suggestion(active(empty))).toBeUndefined();
    expect(change(empty, add)).toBe(empty);
    expect(change(empty, { ...add, name: " Agility " }).projects[0]).toEqual({
      id: "AG",
      name: "Agility",
      goal: "",
      tasks: [],
    });
  });

  it("puts a title-only idea last, and never creates a blank or duplicate task", () => {
    const w = seed();
    const action = { kind: "add", project: "AG", details: { ...emptyDetails, title: "  " } } as const;
    expect(change(w, action)).toBe(w);
    const after = change(w, { ...action, details: { ...emptyDetails, title: "  Triage  " } });
    expect(ids(after, "Backlog")).toEqual(["AG-29", "AG-31", "AG-32"]);
    expect(findTask(after, "AG-32")).toMatchObject({
      title: "Triage",
      type: "Idea",
      priority: "Normal",
    });
    expect(nextId(after.projects[0])).toBe("AG-33");
    expect(openCount(after.projects[0])).toBe(7);
    expect(openCount(w.projects[0])).toBe(6);
  });

  it("preserves cards through rename, and allocates a distinct project key for similar names", () => {
    const w = seed();
    const after = change(w, { kind: "project", id: "AG", name: "Next release", goal: "Ship" });
    expect(after.projects[0].tasks).toEqual(w.projects[0].tasks);
    expect(projectCode(after, "Agility")).toBe("AG2");
  });

  it("prioritizes without reordering and archives without counting a task as done", () => {
    let w = change(seed(), {
      kind: "edit",
      id: "AG-22",
      details: {
        type: "Feature",
        title: "Export all",
        description: "",
        priority: "High",
      },
    });
    expect(ids(w, "Ready")).toEqual(["AG-21", "AG-22"]);
    w = change(w, { kind: "archive", id: "AG-24", archived: true });
    expect(ids(w, "Done")).toEqual(["AG-12"]);
    expect(suggestion(active(w))?.task.id).toBe("AG-19");
    w = change(w, { kind: "archive", id: "AG-24", archived: false });
    expect(ids(w, "Backlog")).toEqual(["AG-29", "AG-31", "AG-24"]);
    expect(findTask(w, "AG-24")?.note).toEqual(findTask(seed(), "AG-24")?.note);
  });
});

describe("Card movement", () => {
  it("honors a chosen position, appends by default and preserves earlier snapshots", () => {
    const saved = seed();
    const moved = change(saved, { kind: "move", id: "AG-22", stage: "Ready", index: 0 });
    expect(ids(moved, "Ready")).toEqual(["AG-22", "AG-21"]);
    const sent = change(moved, { kind: "move", id: "AG-22", stage: "Backlog" });
    expect(ids(sent, "Backlog")).toEqual(["AG-29", "AG-31", "AG-22"]);
    expect(ids(saved, "Ready")).toEqual(["AG-21", "AG-22"]);
    expect(ids(sent, "Ready")).toEqual(["AG-21"]);
  });

  it("keeps one copy of every card across all pairs of source and destination columns", () => {
    for (const source of stages)
      for (const stage of stages) {
        const before = seed();
        const id = ids(before, source)[0];
        for (const index of [0, 1, 5, undefined]) {
          const moved = change(before, { kind: "move", id, stage, index });
          const expected = ids(before, stage).filter((other) => other !== id);
          expected.splice(index ?? expected.length, 0, id);
          expect(ids(moved, stage)).toEqual(expected);
          expect(stages.flatMap((s) => ids(moved, s)).sort()).toEqual(
            before.projects[0].tasks.map((t) => t.id).sort(),
          );
          expect(moved.projects[1]).toEqual(before.projects[1]);
        }
      }
  });

  it("preserves the same task and note on a failed check, completion and reopening", () => {
    const original = findTask(seed(), "AG-24")!;
    let w = seed();
    for (const stage of ["Testing", "In Progress", "Done", "In Progress"] as const) {
      w = change(w, { kind: "move", id: original.id, stage }, now);
      expect(findTask(w, original.id)?.note).toEqual(original.note);
      expect(openCount(w.projects[0])).toBe(stage === "Done" ? 5 : 6);
      expect(suggestion(active(w))?.task.id).toBe(stage === "Done" ? "AG-19" : original.id);
    }
    expect(w.focus).toBe("AG-24");
  });
});

describe("Interruptions and focus", () => {
  it("offers a switch only on an explicit resume or a new start", () => {
    const w = seed();
    const ready = findTask(w, "AG-21")!;
    const started = findTask(w, "AG-24")!;
    expect(beginsFocus(ready, { kind: "move", id: ready.id, stage: "Testing" })).toBe(true);
    expect(beginsFocus(started, { kind: "move", id: started.id, stage: "Testing" })).toBe(false);
    expect(beginsFocus(started, { kind: "resume", id: started.id })).toBe(true);
  });

  it("browsing a project does not change the resume suggestion or duplicate projects", () => {
    let w = seed();
    for (const id of ["BM", "AG", "BM"]) w = change(w, { kind: "visit", id });
    expect(active(w).map((p) => p.id)).toEqual(["BM", "AG"]);
    expect(suggestion(active(w))?.project.id).toBe("AG");
    expect(suggestion([w.projects[0]])).toBeUndefined();
  });

  it("pauses the previous card on focus changes within and across projects", () => {
    const w = change(seed(), { kind: "resume", id: "AG-24" }, now);
    for (const id of ["AG-21", "BM-1"]) {
      const switched = change(w, { kind: "move", id, stage: "In Progress" }, now + 100);
      expect(switched.focus).toBe(id);
      expect(findTask(switched, "AG-24")).toMatchObject({ paused: now + 100, stage: "In Progress" });
      expect(suggestion(active(switched))?.task.note).toBeUndefined();
      expect(findTask(switched, "AG-24")?.note).toEqual(findTask(w, "AG-24")?.note);
    }
  });

  it("does not mutate a saved note when an edit is interrupted or discarded", () => {
    const w = seed();
    const draft = change(w, { kind: "draft", id: "AG-24", draft: note });
    expect(findTask(draft, "AG-24")?.draft).toEqual(note);
    expect(findTask(draft, "AG-24")?.note).toEqual(findTask(w, "AG-24")?.note);
    const discarded = change(draft, { kind: "draft", id: "AG-24" });
    expect(findTask(discarded, "AG-24")?.draft).toBeUndefined();
    expect(findTask(discarded, "AG-24")?.note).toEqual(findTask(w, "AG-24")?.note);
  });

  it("replaces a note once, retains its timestamp on an unchanged pause and can clear it", () => {
    let w = change(seed(), { kind: "resume", id: "AG-24" }, now);
    w = change(w, { kind: "draft", id: "AG-24", draft: note });
    w = change(w, { kind: "note", id: "AG-24", note, pause: false }, now + 1);
    expect(findTask(w, "AG-24")?.draft).toBeUndefined();
    w = change(w, { kind: "note", id: "AG-24", note, pause: true }, now + 2);
    expect(w.focus).toBeUndefined();
    expect(findTask(w, "AG-24")?.note).toEqual({ ...note, saved: now + 1 });
    expect(suggestion(active(w))?.task.id).toBe("AG-24");
    expect(
      findTask(change(w, { kind: "note", id: "AG-24", note: emptyNote, pause: false }), "AG-24")?.note,
    ).toBeUndefined();
  });

  it("frees focus on project archive and restores the task without displacing current work", () => {
    let w = change(seed(), { kind: "resume", id: "AG-24" }, now);
    w = change(w, { kind: "archiveProject", id: "AG", archived: true }, now + 1);
    expect(w.focus).toBeUndefined();
    expect(suggestion(active(w))).toBeUndefined();
    w = change(w, { kind: "move", id: "BM-1", stage: "In Progress" }, now + 2);
    w = change(w, { kind: "archiveProject", id: "AG", archived: false }, now + 3);
    expect(w.focus).toBe("BM-1");
    expect(suggestion(active(w))?.project.id).toBe("BM");
    expect(findTask(w, "AG-24")?.note).toEqual(findTask(seed(), "AG-24")?.note);
  });

  it("uses relative ages from actual note timestamps", () => {
    expect(age(now, now)).toBe("just now");
    expect(age(now - 60_000, now)).toBe("1 minute ago");
    expect(age(now - 3_600_000, now)).toBe("1 hour ago");
    expect(age(findTask(seed(), "AG-24")!.note!.saved, now)).toBe("6 days ago");
  });
});
