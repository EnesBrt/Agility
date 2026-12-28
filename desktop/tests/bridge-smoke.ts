// Included only by scripts/smoke.mjs in a temporary build. Exercise the
// shipped client against the real webview, command permissions and SQLite.
import { getIdentifier } from "@tauri-apps/api/app";
import { fireEvent } from "@testing-library/dom";
import { workspace, type Home, type TaskAction } from "../src/workspace/client";
import { NoteSession } from "../src/workspace/notes";
import { emptyFields } from "../src/workspace/view";

declare const SMOKE_ID: string;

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

async function scenario(initial: Home) {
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
  if (home.appearance === "light" && first.stage === "in_progress") {
    check(first.pausedAt && home.resumeId === first.id, "restart lost the paused task");
    await click("Resume task", ".hero-actions");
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
  if (home.appearance === "dark") {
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
    await workspace.appearance("light");
    return;
  }
  check(
    first.stage === "done" && !first.draft && home.resumeId === null && project.openCount === 2,
    "incorrect completed task",
  );
  check(!document.body.textContent?.includes("Resume task"), "Home offered completed task");
  check(
    first.checks[0]?.status === "passed" && first.checks[1]?.status === "skipped",
    "lost individual check results",
  );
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
