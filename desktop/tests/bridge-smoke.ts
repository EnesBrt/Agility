// Included only by scripts/smoke.mjs in a temporary build. Exercise the
// shipped client against the real webview, command permissions and SQLite.
import { getIdentifier } from "@tauri-apps/api/app";
import { workspace, type Home, type TaskAction } from "../src/workspace/client";
import { NoteSession } from "../src/workspace/notes";
import { emptyFields } from "../src/workspace/view";

declare const SMOKE_ID: string;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}

const change = (home: Home) => ({ version: home.version, operationId: crypto.randomUUID() });
const act = (home: Home, action: TaskAction) => workspace.task(change(home), action);

async function scenario(initial: Home) {
  let home = initial;
  if (home.appearance === "system") {
    check(
      !home.projects.length && !home.archivedProjects.length && home.version.revision === "0",
      "expected empty workspace",
    );
    home = await workspace.save(change(home), { name: "Agility", goal: "Check offline recovery" });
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
    home = await act(home, { type: "resume", id: first.id });
    const active = home.projects[0]!.tasks.find((task) => task.id === first.id)!;
    const editor = await NoteSession.open(home.version, active);
    await editor.flush({ ...fields, nextAction: "Unfinished revision" });
    // The host will terminate us with focus active and a draft on disk.
    await workspace.appearance("dark");
    return;
  }
  const project = home.projects[0]!;
  const [third, second, first] = project.tasks;
  check(third?.code === "AG-3" && second?.code === "AG-2" && first?.code === "AG-1", "changed task order");
  check(
    first.note?.nextAction === "Check keyboard order" && first.note.reference === "offline.rs",
    "lost saved context",
  );
  check(home.focusId === null && first.pausedAt === null, "invented focus or pause");
  if (home.appearance === "dark") {
    check(
      home.resumeId === first.id && first.draft?.nextAction === "Unfinished revision",
      "lost draft after interruption",
    );
    check(document.body.textContent?.includes("Continue draft"), "Home did not render a separate draft");
    const editor = await NoteSession.open(home.version, first);
    home = await editor.finish({ type: "discard" }, emptyFields);
    home = await act(home, { type: "resume", id: first.id });
    home = await act(home, { type: "move", id: first.id, stage: "testing" });
    home = await act(home, { type: "move", id: first.id, stage: "done" });
    check(home.projects[0]!.openCount === 2 && home.resumeId === null, "Done still eligible");
    await workspace.appearance("light");
    return;
  }
  check(
    first.stage === "done" && !first.draft && home.resumeId === null && project.openCount === 2,
    "incorrect completed task",
  );
  check(!document.body.textContent?.includes("Resume task"), "Home offered completed task");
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
    if (!document.querySelector("main .content h1")) {
      await new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (document.querySelector("main .content h1")) {
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
      });
    }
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
