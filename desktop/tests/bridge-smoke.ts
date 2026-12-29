// Included only by scripts/smoke.mjs in a temporary build. Exercise the
// shipped client against the real webview, command permissions and SQLite.
import { getIdentifier } from "@tauri-apps/api/app";
import { fireEvent } from "@testing-library/dom";
import { workspace, type Home, type TaskAction } from "../src/workspace/client";
import { NoteSession } from "../src/workspace/notes";
import { emptyFields } from "../src/workspace/view";

declare const SMOKE_ID: string;
declare const SMOKE_PICKERS: boolean;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}

const change = (home: Home) => ({ version: home.version, operationId: crypto.randomUUID() });
const act = (home: Home, action: TaskAction) => workspace.task(change(home), action);

// Observe React commits instead of relying on animation frames in a hidden window.
function until(ready: () => boolean, message: string) {
  return new Promise<void>((resolve, reject) => {
    const observer = new MutationObserver(checkPage);
    const timer = window.setTimeout(() => {
      observer.disconnect();
      reject(Error(message));
    }, 12_000);
    function checkPage() {
      if (!ready()) return;
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    }
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    checkPage();
  });
}

function button(label: string, scope = "body") {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(scope + " button")).find(
    (item) => !item.disabled && item.textContent?.trim() === label,
  );
}

async function click(label: string, scope?: string) {
  await until(() => Boolean(button(label, scope)), "Missing button " + label);
  button(label, scope)!.click();
}

// Configure a second Backlog column and use the actual Move form. A canceled
// limit warning must keep the selected destination and the database unchanged.
async function checkWorkflow(secondId: string, thirdId: string) {
  await click("Board", ".rail");
  await until(
    () =>
      document.querySelector("main")?.getAttribute("aria-label") === "Board" &&
      !!document.querySelector(".board-tools .column-nav"),
    "no scroll controls for the five-column board",
  );
  const standardBoard = document.querySelector<HTMLElement>(".board")!;
  check(
    document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      standardBoard.scrollWidth > standardBoard.clientWidth,
    "Unexpected widths (window, page, board, columns) " +
      [
        window.innerWidth,
        document.documentElement.scrollWidth,
        standardBoard.clientWidth,
        standardBoard.scrollWidth,
      ].join(", "),
  );
  check(
    standardBoard.querySelectorAll(".lane h2").length === 5 &&
      (standardBoard.querySelector(".lane")?.clientWidth ?? 0) >= 160,
    "board lost column headings or card width",
  );
  const right = document.querySelector<HTMLButtonElement>('.board-tools [aria-label="Scroll board right"]')!;
  right.click();
  await until(
    () => !!document.querySelector('.board-tools [aria-label="Scroll board left"][aria-disabled="false"]'),
    "could not return to the first three columns",
  );
  check(standardBoard.scrollLeft > 0, "five-column board did not pan");
  document.querySelector<HTMLButtonElement>('.board-tools [aria-label="Scroll board left"]')!.click();
  check(standardBoard.scrollLeft <= 1, "five-column board did not return to Backlog");
  await click("Customize board", ".board-actions");
  await click("Add column", ".workflow-form");
  await until(() => document.querySelectorAll(".column-editor").length === 6, "new column missing");
  const extra = document.querySelectorAll(".column-editor")[4]!;
  fireEvent.input(extra.querySelector("input[type=text]")!, { target: { value: "Triage" } });
  fireEvent.change(extra.querySelector("select")!, { target: { value: "backlog" } });
  fireEvent.input(extra.querySelector("input[type=number]")!, { target: { value: "1" } });
  const dialog = extra.closest<HTMLElement>(".modal")!;
  check(dialog.scrollWidth <= dialog.clientWidth + 1, "board settings overflow at minimum size");
  await click("Save board", ".workflow-form");
  const selector = '.lane[aria-label="Triage"]';
  await until(() => !!document.querySelector(selector), "custom column not shown");
  const key = document.querySelector<HTMLElement>(selector)!.dataset.column;
  check(key && key !== "backlog", "missing custom column identity");
  const grid = document.querySelector<HTMLElement>(".board.extended")!;
  const forward = '[aria-label="Scroll board right"][aria-disabled="false"]';
  await until(() => !!document.querySelector(forward), "missing scroll controls");
  document.querySelector<HTMLButtonElement>(forward)!.click();
  check(grid.scrollLeft > 0, "board did not scroll right");
  const back = '[aria-label="Scroll board left"][aria-disabled="false"]';
  await until(() => !!document.querySelector(back), "no way back to first column");
  document.querySelector<HTMLButtonElement>(back)!.click();
  check(grid.scrollLeft <= 1, "board did not scroll left");
  const choose = async (id: string) => {
    document.getElementById("task-" + id)!.click();
    await click("Move", ".sheet");
    await until(() => !!document.querySelector('.sheet[aria-label="Move task"] select'), "move not open");
    const field = document.querySelector<HTMLSelectElement>('.sheet[aria-label="Move task"] select')!;
    fireEvent.change(field, { target: { value: key } });
    await click("Move task", ".sheet");
    return field;
  };
  await choose(secondId);
  await until(
    () => !!document.querySelector(selector + " .task-card") && !document.querySelector(".sheet"),
    "card did not arrive in Triage",
  );
  check(
    document.querySelector(selector + " .column-count.full")?.textContent === "1/1",
    "missing full column count",
  );
  const selected = await choose(thirdId);
  await click("Go back", ".sheet");
  await until(() => document.querySelectorAll(".sheet").length === 1, "limit warning stayed open");
  check(selected.isConnected && selected.value === key, "limit warning lost selected destination");
  await click("Cancel", ".sheet");
  await until(() => !document.querySelector(".sheet"), "move did not close");
  const board = document.querySelector<HTMLElement>(".board.extended")!;
  check(
    board.scrollWidth > board.clientWidth && board.getBoundingClientRect().right <= window.innerWidth + 1,
    "extra columns do not scroll within the workspace",
  );
  check(
    document.querySelector(selector + " .task-card")?.id === "task-" + secondId,
    "wrong custom placement",
  );
}

// The runner operates only the platform file choosers. Here we check the
// embedded webview, including focus changes that do not mutate the DOM.
async function checkPickers() {
  await click("Settings", ".rail");
  const before = await workspace.load();
  const waitForFocus = async (label: string, step: string) => {
    for (let i = 0; i < 320; i++) {
      const error = document.querySelector('[role="alert"]');
      if (error) throw Error(error.textContent || "Picker failure");
      if (!document.querySelector('main[aria-busy="true"]') && button(label) === document.activeElement)
        return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw Error(
      step +
        " expected " +
        label +
        ", got " +
        document.activeElement?.tagName +
        ", busy=" +
        document.querySelector("main")?.getAttribute("aria-busy") +
        ", inert=" +
        !!button(label)?.closest("[inert]") +
        ", notice=" +
        document.querySelector(".notice")?.textContent?.slice(0, 40),
    );
  };
  for (const label of ["Create backup", "Restore backup"]) {
    await until(() => !!button(label), "Missing " + label);
    const trigger = button(label)!;
    // The previous task sheet releases its focus scope on the next frame.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    trigger.focus();
    await waitForFocus(label, "Before opening");
    trigger.click();
    await until(
      () => trigger.disabled || !!document.querySelector('main[aria-busy="true"]'),
      "Picker did not open",
    );
    await waitForFocus(label, "After native cancel");
    check(!document.querySelector(".sheet"), "Cancel opened a preview");
    trigger.click();
    await until(() => !!document.querySelector('main[aria-busy="true"]'), "Picker did not reopen");
    if (label === "Create backup") {
      await waitForFocus(label, "After native save");
      const receipt = document.querySelector(".notice")?.textContent;
      check(
        receipt?.toLowerCase().includes("picker-roundtrip.agility"),
        "Save path missing. Picker returned " +
          (receipt?.split(/[\\/]/).at(-1)?.slice(0, 72) ?? "no receipt"),
      );
    } else {
      await waitForFocus("Cancel", "Preview");
      const rows = document.querySelectorAll('.summary[aria-label="Workspace comparison"] tbody tr');
      check(
        rows.length === 2 &&
          rows[0]?.querySelector("td")?.textContent === rows[1]?.querySelector("td")?.textContent,
        "Unexpected project total",
      );
      const cells = (row: Element) =>
        Array.from(row.querySelectorAll("td"), (cell) => cell.textContent).join("|");
      check(cells(rows[0]!) === cells(rows[1]!), "Restored totals differ");
      const details = document.querySelector<HTMLDetailsElement>(".backup-history");
      check(details, "Missing project history in preview");
      details.open = true;
      const history = details.querySelectorAll("tbody tr");
      check(
        history.length === 2 && cells(history[0]!) === cells(history[1]!),
        "Project history totals differ",
      );
      check(
        document.querySelector(".backup-project")?.textContent?.includes("Agility"),
        "Unexpected backup project",
      );
      await click("Cancel", ".sheet");
      await waitForFocus(label, "After preview cancel");
    }
  }
  const after = await workspace.load();
  check(
    after.version.revision === before.version.revision && !after.hasRecovery,
    "Canceled preview changed data",
  );
}

async function largeProject(home: Home) {
  const last = home.projects[0]!.tasks.find((task) => task.title === "Import record 5000")!;
  await click("Board", ".rail");
  await until(() => !!document.querySelector(".board:not(.compact) .task-card"), "large board missing");
  const lane = document.querySelector<HTMLElement>('.lane[data-column="backlog"]')!;
  const range = lane.querySelector<HTMLSelectElement>(".task-pages")!;
  check(
    range.options.length >= 100 && lane.querySelectorAll(".task-card").length === 50,
    "large board rendered all cards",
  );
  fireEvent.change(range, { target: { value: range.options[range.options.length - 1]!.value } });
  await until(() => !!document.getElementById("task-" + last.id), "last board range lost the final card");
  check(document.documentElement.scrollWidth <= window.innerWidth + 1, "large board overflowed");

  await click("Backlog", ".rail");
  await until(() => !!document.querySelector(".row-title"), "large backlog missing");
  fireEvent.input(document.querySelector(".page-head input")!, { target: { value: last.code } });
  await until(
    () =>
      document.querySelectorAll(".row-title").length === 1 && !!document.getElementById("task-" + last.id),
    "filtered backlog lost the final task",
  );
  await click("Search", ".rail");
  await until(() => !!document.getElementById("global-search"), "large search missing");
  fireEvent.input(document.getElementById("global-search")!, { target: { value: last.code } });
  await until(
    () =>
      document.querySelectorAll(".search-result").length === 1 &&
      !!document.getElementById("task-" + last.id),
    "global search lost the final task",
  );
  check((await workspace.load()).version.revision === home.version.revision, "browsing changed the project");
  await workspace.appearance("light");
}

async function scenario(initial: Home) {
  if ((initial.projects[0]?.tasks.length ?? 0) >= 5000) return largeProject(initial);
  let home = initial;
  if (home.appearance === "system") {
    check(
      !home.projects.length && !home.archivedProjects.length && home.version.revision === "0",
      "expected empty workspace",
    );
    check((await workspace.recovery()).length === 0, "unexpected recovery data");
    home = await workspace.save(change(home), {
      name: "Agility",
      goal: "Check offline recovery",
      definition: ["Try the keyboard", "Review the diff"],
    });
    const projectId = home.projects[0]!.id;
    for (const title of ["Keep order", "Search", "Export"]) {
      home = await act(home, {
        type: "add",
        projectId,
        details: { title, description: "", kind: "idea", priority: "normal" },
      });
    }
    const [first, second, third] = home.projects[0]!.tasks;
    check(first && second && third, "missing tasks");
    home = await act(home, { type: "move", id: third.id, stage: "backlog", before: second.id });
    home = await act(home, { type: "move", id: first.id, stage: "in_progress" });
    check(home.focusId === first.id && home.resumeId === first.id, "focus did not start");
    const session = await NoteSession.open(home.version, first);
    const fields = { ...emptyFields, nextAction: "Check keyboard order", reference: "offline.rs" };
    home = await session.finish({ type: "save", note: { type: "replace", fields }, pause: true }, fields);
    check(home.focusId === null && home.resumeId === first.id, "pause lost its task");
    home = await workspace.sprint(change(home), {
      type: "save",
      projectId,
      goal: "Check offline recovery",
      review: { type: "sessions", count: 5 },
      start: false,
      items: [
        { taskId: first.id, optional: false },
        { taskId: second.id, optional: true },
      ],
    });
    check(
      home.projects[0]?.sprints[0]?.startedAt === null && home.focusId === null && home.resumeId === first.id,
      "planning changed focus",
    );
    await workspace.appearance("light");
    return;
  }
  const project = home.projects[0]!;
  const [third, second, first] = project.tasks;
  check(third?.code === "AG-3" && second?.code === "AG-2" && first?.code === "AG-1", "changed task order");
  check(
    first.note?.nextAction === "Check keyboard order" && first.note.reference === "offline.rs",
    "lost saved context",
  );
  check(home.focusId === null, "invented focus after restart");
  check(
    project.definition.length === 2 && first.checks.length === 2 && first.checksStarted,
    "lost project checks",
  );
  check(!second.checksStarted && second.checks.length === 0, "started a backlog task");
  const sprint = project.sprints.find((plan) => plan.number === 1);
  check(
    sprint?.goal === "Check offline recovery" &&
      sprint.review.type === "sessions" &&
      sprint.review.count === 5,
    "lost sprint goal or target",
  );
  check(
    sprint.items.length === 2 &&
      sprint.items[0]?.taskId === first.id &&
      !sprint.items[0].optional &&
      sprint.items[1]?.taskId === second.id &&
      sprint.items[1].optional,
    "lost sprint scope",
  );
  if (home.appearance === "light" && first.stage === "in_progress") {
    check(first.pausedAt && home.resumeId === first.id, "restart lost the paused task");
    check(sprint.startedAt === null, "draft started by itself");
    check(!sprint.sessions.length, "session in draft");
    await click("Sprint", ".rail");
    await click("Continue planning");
    await click("Start sprint", ".sprint-form");
    await until(
      () => document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") === "0",
      "draft did not start",
    );
    await click("Log session", ".sprint-head");
    await until(() => !!document.querySelector(".session-form textarea"), "missing session editor");
    const log = document.querySelector<HTMLTextAreaElement>(".session-form textarea")!;
    fireEvent.input(log, { target: { value: "Checked keyboard order" } });
    await click("Log session", ".session-form");
    await until(() => !!document.querySelector(".session-log"), "missing first session");
    home = await workspace.load();
    check(home.focusId === null && home.resumeId === first.id, "logging changed the paused task");
    await click("Review sprint", ".sprint-head");
    await until(() => !!document.querySelector(".review-form textarea"), "review did not open");
    fireEvent.input(document.querySelector(".review-form textarea")!, {
      target: { value: "Reopened offline" },
    });
    await click("Save draft", ".review-form");
    await until(() => !!button("Continue review", ".sprint-head"), "review draft was not saved");
    await click("Home", ".rail");
    await click("Resume task", ".hero-actions");
    await click("Add check", ".sheet");
    await until(() => !!document.querySelector(".check-form input"), "missing new check");
    const checkField = document.querySelector<HTMLInputElement>(".check-form input")!;
    fireEvent.input(checkField, { target: { value: "Confirm keyboard focus" } });
    fireEvent.keyDown(checkField, { key: "n", ctrlKey: true });
    await until(() => !!document.querySelector(".quick-capture input"), "capture did not open over a task");
    // A nested focus scope can replace the first autofocus in WebKit.
    const title = document.querySelector(".quick-capture input");
    for (let attempt = 0; attempt < 60 && document.activeElement !== title; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    check(document.activeElement === title, "the quick capture title did not receive focus");
    await click("Cancel", ".quick-capture");
    await until(() => !document.querySelector(".quick-capture"), "capture did not close");
    check(
      checkField.isConnected && checkField.value === "Confirm keyboard focus",
      "capture lost the unfinished check",
    );
    await click("Cancel", ".check-form");
    await click("Edit note", ".sheet");
    await until(
      () => document.querySelectorAll(".note-form textarea").length === 2,
      "note editor did not open",
    );
    const field = document.querySelectorAll<HTMLTextAreaElement>(".note-form textarea")[1]!;
    check(field.value === first.note.nextAction, "wrong editor after one-click resume");
    const started = performance.now();
    fireEvent.input(field, { target: { value: "Unfinished revision" } });
    await until(
      () => document.querySelector(".note-form [role=status]")?.textContent === "Draft saved locally",
      "idle draft did not save",
    );
    const elapsed = Math.round(performance.now() - started);
    check(elapsed <= 2000, "Draft acknowledgement took " + elapsed + " ms");
    home = await workspace.load();
    check(
      home.focusId === first.id && home.projects[0]!.tasks[2]?.draft?.nextAction === "Unfinished revision",
      "draft was not durable",
    );
    // The host will terminate the real editor with a draft on disk.
    await workspace.appearance("dark");
    return;
  }
  check(first.pausedAt === null, "invented pause");
  check(
    sprint.sessions.length === 1 && sprint.sessions[0]?.note === "Checked keyboard order",
    "incorrect session log after restart",
  );
  if (home.appearance === "dark") {
    check(sprint.startedAt && !sprint.endedAt, "lost active sprint on interruption");
    check(
      sprint.assessment?.outcome === null && sprint.assessment.result === "Reopened offline",
      "lost review draft",
    );
    check(
      home.resumeId === first.id && first.draft?.nextAction === "Unfinished revision",
      "lost draft after interruption",
    );
    check(document.body.textContent?.includes("Continue draft"), "Home did not render a separate draft");
    await click("Discard", ".draft-info");
    await click("Discard draft", ".sheet");
    await until(() => !document.querySelector(".draft-info"), "draft still shown");
    await click("Resume task", ".hero-actions");
    await click("Move to Testing", ".sheet");
    for (const [stage, action] of [
      ["testing", "Back to work"],
      ["in_progress", "Move to Testing"],
      ["testing", "Mark done"],
    ] as const) {
      const selector = `.board:not(.compact) [data-stage="${stage}"] [data-task="${first.id}"]`;
      await until(
        () => !!document.querySelector(selector) && !document.querySelector(".sheet"),
        "missing card in " + stage,
      );
      document.querySelector<HTMLButtonElement>(selector)!.click();
      if (action === "Mark done") {
        await click("Try the keyboard", ".sheet");
        await until(
          () => !!document.querySelector('.sheet [role="checkbox"][aria-checked="true"]'),
          "check did not update in the open task",
        );
        await click("Mark done", ".sheet");
        await click("Go back", ".sheet");
        await until(() => Boolean(button("Mark done", ".sheet")), "cancel did not return to the task");
        const current = (await workspace.load()).projects[0]!.tasks[2]!;
        check(
          current.stage === "testing" &&
            current.checks[0]?.status === "passed" &&
            current.checks[1]?.status === "pending",
          "cancel changed the task or lost a result",
        );
      }
      await click(action, ".sheet");
      if (action === "Mark done") await click("Skip remaining and mark done", ".sheet");
    }
    await until(
      () => !!document.querySelector('[data-stage="done"] .task-card'),
      "completion was not displayed",
    );
    home = await workspace.load();
    check(home.projects[0]!.openCount === 2 && home.resumeId === null, "Done still eligible");
    await click("Sprint", ".rail");
    await until(
      () => document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") === "1",
      "missing sprint progress",
    );
    await click("Log session", ".sprint-head");
    await click("Log session", ".session-form");
    await until(
      () => document.querySelector(".sprint-target")?.textContent?.includes("2 of 5") === true,
      "missing extra session",
    );
    document.querySelector<HTMLElement>(".session-log summary")!.click();
    document.querySelector<HTMLButtonElement>('[aria-label="Remove session 2"]')!.click();
    await click("Remove session", ".sheet");
    await until(
      () => document.querySelector(".sprint-target")?.textContent?.includes("1 of 5") === true,
      "session correction failed",
    );
    check(
      document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuemax") === "1",
      "optional task counted as essential",
    );
    await click("Continue review", ".sprint-head");
    await until(() => !!document.querySelector(".review-form select"), "review did not reopen");
    const notes = document.querySelectorAll<HTMLTextAreaElement>(".review-form textarea");
    check(notes[0]?.value === "Reopened offline", "missing review note");
    await click("Save and end sprint", ".review-form");
    await until(() => !!document.querySelector("#outcome-error"), "ended without an explicit outcome");
    fireEvent.change(document.querySelector(".review-form select")!, { target: { value: "partial" } });
    fireEvent.input(notes[1]!, { target: { value: "Try a second device" } });
    await click("Save and end sprint", ".review-form");
    await click("Plan sprint", ".sprint-head");
    await click("Carry over 1 unfinished task", ".sprint-form");
    const goal = document.querySelector<HTMLInputElement>(".sprint-form input:not([type])");
    check(goal, "missing goal field");
    fireEvent.input(goal, { target: { value: "Continue exporting" } });
    fireEvent.change(document.querySelector(".plan-fields select")!, { target: { value: "goal" } });
    await until(
      () => !document.querySelector('.plan-fields input[type="number"]'),
      "unexpected session target",
    );
    await click("Save draft", ".sprint-form");
    await until(
      () => document.querySelector("#sprint-title")?.textContent === "Continue exporting",
      "carried task was not saved",
    );
    const rail = document.querySelector<HTMLElement>(".rail");
    check(
      rail && rail.scrollHeight <= rail.clientHeight + 1 && rail.scrollWidth <= rail.clientWidth + 1,
      "sidebar overflow at minimum size",
    );
    await click("Search", ".rail");
    await until(() => !!document.getElementById("global-search"), "missing global search");
    fireEvent.input(document.getElementById("global-search")!, { target: { value: "AG-3" } });
    await until(
      () => document.querySelectorAll(".search-result").length === 1,
      "search didn't narrow results",
    );
    document.querySelector<HTMLButtonElement>(".search-result")!.click();
    await click("Edit task", ".sheet");
    await until(() => !!document.querySelector('[aria-describedby="label-tip"]'), "missing label editor");
    fireEvent.input(document.querySelector('[aria-describedby="label-tip"]')!, {
      target: { value: "Release, offline, OFFLINE" },
    });
    const debt = Array.from(document.querySelectorAll<HTMLLabelElement>(".sheet label")).find(
      (l) => l.textContent?.trim() === "Technical debt",
    );
    check(debt, "missing debt toggle");
    debt.querySelector("input")!.click();
    await click("Planning · hierarchy, estimate and criteria", ".sheet");
    const planFields = document.getElementById("task-plan")!;
    fireEvent.change(planFields.querySelector("select")!, { target: { value: "subtask" } });
    await until(() => planFields.querySelectorAll("select").length === 2, "no parent control");
    fireEvent.change(planFields.querySelectorAll("select")[1]!, { target: { value: second.id } });
    fireEvent.input(planFields.querySelector("input")!, { target: { value: "45" } });
    fireEvent.input(planFields.querySelector("textarea")!, { target: { value: "Opens offline" } });
    await click("Save changes", ".sheet");
    await until(() => !!document.querySelector(".search-result .task-labels"), "labels missing after edit");
    document.querySelector<HTMLButtonElement>(".search-result")!.click();
    await click("Dependencies and blockers", ".sheet");
    await until(() => !!document.querySelector(".link-editor input"), "missing dependency editor");
    const requirement = Array.from(document.querySelectorAll<HTMLButtonElement>(".link-choices button")).find(
      (el) => el.textContent?.includes("AG-2"),
    );
    check(requirement, "missing prerequisite");
    requirement.click();
    fireEvent.input(document.querySelector(".link-editor input:not([type])")!, {
      target: { value: "Test device unavailable" },
    });
    fireEvent.input(document.querySelector(".link-editor textarea")!, {
      target: { value: "Check in the lab" },
    });
    await click("Save links", ".link-editor");
    await until(() => !!document.querySelector(".task-links .manual-blocker"), "manual blocker missing");
    await click("Start task", ".sheet");
    await click("Go back", ".sheet");
    await until(
      () => !!document.querySelector(".task-links .manual-blocker"),
      "canceled move lost its details",
    );
    document.querySelector<HTMLButtonElement>('.sheet [aria-label="Close"]')!.click();
    await until(() => !document.querySelector(".sheet"), "task did not close");
    await click("Save view", ".view-actions");
    await until(() => !!document.querySelector(".sheet input"), "missing view name");
    fireEvent.input(document.querySelector(".sheet input")!, { target: { value: "Export check" } });
    await click("Save view", ".sheet");
    await until(() => !!document.querySelector('[aria-label="Saved views"]'), "saved view not shown");
    await checkWorkflow(second.id, third.id);
    await click("Roadmap", ".rail");
    await click("New version", ".product-page");
    await until(() => !!document.querySelector(".version-fields input"), "missing version form");
    fireEvent.input(document.querySelector(".version-fields input")!, { target: { value: "Beta" } });
    fireEvent.input(document.querySelector(".version-form textarea")!, {
      target: { value: "Export offline" },
    });
    await click("Add milestone", ".version-form");
    await until(() => !!document.querySelector('[aria-label="Milestone 1"]'), "missing milestone");
    fireEvent.input(document.querySelector('[aria-label="Milestone 1"]')!, {
      target: { value: "Check backup" },
    });
    for (const label of ["Include AG-1", "Include AG-2", "Require AG-2"]) {
      const selector = '.version-form [aria-label="' + label + '"]';
      await until(() => !!document.querySelector(selector), "missing " + label);
      document.querySelector<HTMLInputElement>(selector)!.click();
    }
    const planDialog = document.querySelector<HTMLElement>(".version-form")!.closest<HTMLElement>(".modal")!;
    check(planDialog.scrollWidth <= planDialog.clientWidth + 1, "version form overflow");
    await click("Create version", ".version-form");
    await until(() => document.querySelectorAll(".version-task").length === 2, "version scope not saved");
    check(document.querySelectorAll(".coverage li").length === 2, "wrong sprint coverage");
    await click("Review release", ".version-detail");
    await click("Add check", ".release-form");
    await until(() => !!document.querySelector(".release-form select"), "no release check status");
    fireEvent.input(document.querySelector('[aria-label="Release check 1"]')!, {
      target: { value: "Clean install" },
    });
    fireEvent.change(document.querySelector(".release-form select")!, { target: { value: "failed" } });
    await click("Save draft", ".release-form");
    await until(
      () => document.querySelector(".version-list")?.textContent?.includes("Review draft") === true,
      "release draft not saved",
    );
    await click("Journal", ".rail");
    await click("New entry", ".journal");
    await until(() => !!document.querySelector(".journal-form input"), "entry editor missing");
    fireEvent.input(document.querySelector(".journal-form input")!, { target: { value: "Store offline" } });
    fireEvent.input(document.querySelector(".journal-form textarea")!, {
      target: { value: "SQLite for portability" },
    });
    fireEvent.change(document.querySelectorAll(".journal-form select")[1]!, { target: { value: second.id } });
    await click("Save entry", ".journal-form");
    await until(
      () => document.querySelector(".journal-list")?.textContent?.includes("Store offline") === true,
      "entry not saved",
    );
    await click("Insights", ".rail");
    await click("Retrospectives", ".insights");
    await click("New retrospective", ".insights");
    await until(() => !!document.querySelector(".retro-form textarea"), "retrospective editor missing");
    check(
      document.querySelector(".previous-experiment")?.textContent?.includes("Try a second device"),
      "previous improvement was lost",
    );
    fireEvent.input(document.querySelector(".retro-form textarea")!, {
      target: { value: "Keyboard recovery" },
    });
    await click("Save draft", ".retro-form");
    await until(() => !!button("Continue retrospective", ".insights"), "retrospective draft not saved");
    await workspace.appearance("light");
    return;
  }
  check(
    first.stage === "done" && !first.draft && home.resumeId === null && project.openCount === 2,
    "incorrect completed task",
  );
  // The harness uses the disposable device preference for checkpoints.
  // Tell the native helper that Home is mounted and the window is stable.
  if (SMOKE_PICKERS) await workspace.appearance("dark");
  const triage = project.columns[4];
  check(
    triage?.name === "Triage" &&
      triage.stage === "backlog" &&
      triage.limit === 1 &&
      second.columnId === triage.id &&
      third.columnId === null &&
      second.stage === "backlog",
    "lost board order, limit or task placement on restart",
  );
  check(!document.body.textContent?.includes("Resume task"), "Home offered completed task");
  check(
    sprint.endedAt && sprint.items[0]?.stageAtEnd === "done" && sprint.items[1]?.stageAtEnd === "backlog",
    "lost sprint history",
  );
  check(
    sprint.assessment?.outcome === "partial" &&
      sprint.assessment.result === "Reopened offline" &&
      sprint.assessment.improvement === "Try a second device",
    "lost sprint assessment",
  );
  const next = project.sprints[0];
  check(
    next?.number === 2 &&
      !next.sessions.length &&
      next.review.type === "goal" &&
      next.assessment === null &&
      next.startedAt === null &&
      next.goal === "Continue exporting" &&
      next.items.length === 1 &&
      next.items[0]?.taskId === second.id &&
      next.items[0].optional,
    "incorrect carry-over after restart",
  );
  check(
    first.checks[0]?.status === "passed" && first.checks[1]?.status === "skipped",
    "lost individual check results",
  );
  await click("Sprint", ".rail");
  await click("Continue planning", ".sprint-head");
  await until(() => !!document.querySelector(".plan-fields select"), "missing planner after restart");
  check(
    document.querySelector<HTMLSelectElement>(".plan-fields select")?.value === "goal",
    "goal mode changed",
  );
  document.querySelector<HTMLInputElement>('[aria-label="Include AG-3 Export"]')!.click();
  await click("Start sprint", ".sprint-form");
  await until(() => !!button("Review sprint", ".sprint-head"), "goal sprint did not start");
  home = await workspace.load();
  const goalPlan = home.projects[0]?.sprints[0];
  check(
    goalPlan?.review.type === "goal" &&
      goalPlan.startedAt &&
      !goalPlan.endedAt &&
      !goalPlan.sessions.length &&
      !goalPlan.assessment &&
      home.focusId === null,
    "incorrect goal sprint",
  );
  check(
    home.views[0]?.name === "Export check" && home.views[0].filters.query === "AG-3",
    "search did not survive restart",
  );
  await click("Search", ".rail");
  await until(() => !!document.querySelector('[aria-label="Saved views"]'), "saved views did not reopen");
  fireEvent.change(document.querySelector('[aria-label="Saved views"]')!, {
    target: { value: home.views[0].id },
  });
  await until(() => document.querySelectorAll(".search-result").length === 1, "saved search was not applied");
  check(
    document.querySelector(".search-result .task-labels")?.textContent === "Releaseofflinedebt",
    "labels changed after restart",
  );
  const planned = home.projects[0]?.tasks.find((task) => task.code === "AG-3");
  check(
    planned?.plan.parentId === second.id && planned.plan.estimateMinutes === 45,
    "lost task hierarchy after restart",
  );
  check(
    planned.links.dependsOn[0] === second.id &&
      planned.links.unblock === "Check in the lab" &&
      planned.stage === "backlog" &&
      document.querySelector(".search-result .block-mark")?.textContent?.includes("Test device unavailable"),
    "blocker or position changed across restart",
  );
  document.querySelector<HTMLButtonElement>(".search-result")!.click();
  await until(() => !!document.querySelector(".criteria input"), "acceptance criteria unavailable");
  document.querySelector<HTMLInputElement>(".criteria input")!.click();
  await until(
    () =>
      document.querySelector(".task-breakdown .plan-summary")?.textContent?.includes("1/1 accepted") === true,
    "acceptance result missing",
  );
  document.querySelector<HTMLButtonElement>(".parent-link")!.click();
  await until(() => !!document.querySelector(".child-items button"), "linked subtask unavailable");
  check(document.querySelector(".child-items")?.textContent?.includes("AG-3"), "wrong subtask");
  document.querySelector<HTMLButtonElement>('.sheet [aria-label="Close"]')!.click();
  await until(() => !document.querySelector(".sheet"), "parent did not close");
  await click("Roadmap", ".rail");
  await until(() => !!document.querySelector(".version-detail h2"), "version did not reopen");
  check(
    document.querySelector(".version-detail h2")?.textContent === "Beta" &&
      document.querySelector(".version-detail")?.textContent?.includes("Check backup") &&
      document.querySelector(".version-detail")?.textContent?.includes("1 of 1 required done"),
    "lost version details",
  );
  check(document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, "roadmap overflow");
  await click("Review release", ".version-detail");
  await until(() => !!document.querySelector(".release-form select"), "lost release check");
  check(
    document.querySelector<HTMLSelectElement>(".release-form select")?.value === "failed",
    "failed result lost",
  );
  document.querySelector<HTMLInputElement>(".release-form .tool-check input")!.click();
  check(!button("Record release", ".release-form"), "released with failed checks");
  fireEvent.change(document.querySelector(".release-form select")!, { target: { value: "passed" } });
  await click("Record release", ".release-form");
  await click("Confirm release", ".release-form");
  await until(() => !!document.querySelector(".shipped .release-log"), "recording release failed");
  const log = document.querySelector<HTMLTextAreaElement>(".shipped .release-log textarea")!.value;
  check(log.includes("AG-1") && !log.includes("AG-2"), "wrong changelog");
  check(
    (await workspace.load()).projects[0]?.versions[0]?.release.shipment?.changes.length === 1,
    "release missing in SQLite",
  );
  await click("Journal", ".rail");
  await until(() => !!document.querySelector(".journal-search input"), "journal missing");
  const history = document.querySelector(".journal-list")?.textContent;
  check(
    history?.includes("Reopened offline") && history.includes("Store offline") && history.includes("Beta"),
    "missing project history",
  );
  fireEvent.input(document.querySelector(".journal-search input")!, { target: { value: "AG-2 sqlite" } });
  await until(() => document.querySelectorAll(".journal-list li").length === 1, "journal search failed");
  check(
    document.querySelector(".journal-list")?.textContent?.includes("Store offline"),
    "missing linked decision",
  );
  check(document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, "journal overflow");
  await click("Git", ".journal-tabs");
  await until(() => !!document.querySelector(".git-message"), "no offline repository feedback");
  check(
    document.querySelector(".git-message")?.textContent?.includes("Couldn’t read the repository"),
    "repository IPC failed",
  );
  fireEvent.change(document.querySelector(".git-selectors select")!, { target: { value: second.id } });
  await until(
    () => document.querySelector(".git-ref")?.textContent === "topic/AG-2",
    "offline Git link missing",
  );
  await click("Disconnect", ".git-panel");
  await until(() => !!button("Connect repository", ".git-panel"), "disconnect failed");
  const disconnected = (await workspace.load()).projects[0]?.git;
  check(
    disconnected && !disconnected.connected && disconnected.links.length === 1,
    "lost link on disconnect",
  );
  await click("Insights", ".rail");
  await click("84 days", ".period-controls");
  await until(() => document.querySelectorAll(".trend-bars button").length === 12, "weekly trend missing");
  const totals = document.querySelectorAll(".report-totals dd:first-of-type");
  check(
    totals[0]?.textContent === "1" && totals[1]?.textContent !== "—" && totals[2]?.textContent === "1",
    "incorrect throughput, cycle or logged work",
  );
  check(
    document.querySelector(".insights")?.textContent?.includes("Test device unavailable"),
    "missing dashboard blocker",
  );
  await click("Technical debt · 1", ".insights");
  await until(
    () => document.querySelector(".insights")?.textContent?.includes("Estimate 45m") === true,
    "missing debt",
  );
  check(
    document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    "insights overflow",
  );
  await click("Retrospectives", ".insights");
  await click("Continue retrospective", ".insights");
  await until(() => !!document.querySelector(".retro-form textarea"), "draft missing after restart");
  const reflections = document.querySelectorAll<HTMLTextAreaElement>(".retro-form textarea");
  check(reflections[0]?.value === "Keyboard recovery", "draft changed after restart");
  fireEvent.change(document.querySelector(".previous-experiment select")!, { target: { value: "mixed" } });
  fireEvent.input(reflections[2]!, { target: { value: "Check a clean restore" } });
  await click("Finish retrospective", ".retro-form");
  await until(
    () => document.querySelector(".retro-history")?.textContent?.includes("Check a clean restore") === true,
    "reflection missing",
  );
  const beforeSuggest = await workspace.load();
  await click("Suggest a task", ".insights");
  await click("60 min", ".suggestion");
  await click("Show unestimated tasks (1)", ".suggestion");
  await until(
    () => document.querySelector(".suggested-task")?.textContent?.includes("AG-2") === true,
    "wrong suggested task",
  );
  check(!document.querySelector(".suggested-task")?.textContent?.includes("AG-3"), "blocked task suggested");
  await click("View task", ".suggestion");
  await until(
    () => document.querySelector(".sheet h2")?.textContent?.includes("AG-2") === true,
    "suggestion did not open task",
  );
  document.querySelector<HTMLButtonElement>('.sheet [aria-label="Close"]')!.click();
  await until(() => !document.querySelector(".sheet"), "suggestion stayed open");
  const afterSuggest = await workspace.load();
  check(
    beforeSuggest.version.revision === afterSuggest.version.revision &&
      beforeSuggest.focusId === afterSuggest.focusId,
    "suggestion changed focus or committed work",
  );
  if (SMOKE_PICKERS) await checkPickers();
  await workspace.appearance("system");
}

async function run() {
  // Never run fixtures under a development, production or reused identifier.
  if (
    !/^io\.github\.enesbrt\.agility\.smoke[a-f0-9]{32}$/.test(SMOKE_ID) ||
    (await getIdentifier()) !== SMOKE_ID
  )
    return;
  try {
    const home = await workspace.load();
    await until(() => !!document.querySelector("main .content h1"), "Home did not load");
    await scenario(home);
  } catch (error) {
    const home = await workspace.load();
    const message = String(error)
      .replace(/[\r\n\0]+/g, " ")
      .slice(0, 200);
    await workspace.save(change(home), { name: "Smoke failure", goal: message });
  }
}

void run();
