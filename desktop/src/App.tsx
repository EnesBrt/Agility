import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { SlidersHorizontal, WarningCircle, X } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { ProjectDialog } from "./features/Dialog";
import { RecoveryDialog, RestoreDialog } from "./features/Recovery";
import { ProjectHome, Projects, Settings, Welcome } from "./features/Pages";
import { Backlog, Board, type BoardProps } from "./features/Board";
import { Navigation, Toolbar, type Page } from "./features/Navigation";
import type { ToolDialog, ToolDialogProps } from "./features/ProjectTools";
import { Journal } from "./features/Journal";
import { Insights } from "./features/Insights";
import { Roadmap } from "./features/Roadmap";
import { WorkflowDialog } from "./features/Workflow";
import { affectsBoard, limitWarnings, type BoardAction } from "./workspace/workflow";
import { LinksDialog } from "./features/Dependencies";
import { blockers, becomesAvailable } from "./workspace/dependencies";
import { SearchPage, ViewDialog, type ViewEditor } from "./features/Search";
import { QuickCapture, Shortcuts, pageKeys } from "./features/Productivity";
import { ConfirmDialog, MoveForm, TaskDetail, TaskForm, type Confirmation } from "./features/TaskDialogs";
import { NoteDialog } from "./features/NoteDialog";
import { SprintPage, SprintStrip } from "./features/Sprint";
import { SprintDialog } from "./features/SprintDialog";
import { SprintReview } from "./features/SprintReview";
import { LogSessionDialog, SessionTime } from "./features/WorkSessions";
import { currentSprint, hasReview } from "./workspace/sprints";
import { NoteSession } from "./workspace/notes";
import {
  column,
  columnKey,
  columnName,
  defaultName,
  countLabel,
  firstTask,
  locate,
  pendingChecks,
  stageNames,
} from "./workspace/view";
import {
  messageFor,
  workspace,
  type Change,
  type Home,
  type Preview,
  type Project,
  type ProjectInput,
  type RecoveryCopy,
  type SavedView,
  type Sprint,
  type SprintAction,
  type Task,
  type TaskAction,
  type WorkSession,
} from "./workspace/client";

type Panel =
  | { type: "tool"; render: ToolDialog }
  | { type: "shortcuts" }
  | { type: "workflow"; project: Project }
  | { type: "view"; editor: ViewEditor }
  | { type: "project"; project?: Project }
  | { type: "history"; copies: RecoveryCopy[] }
  | { type: "restore"; preview: Preview; copies?: RecoveryCopy[] }
  | { type: "create"; project: Project; parent?: Task }
  | { type: "sprint"; project: Project }
  | { type: "session"; projectId: string; sprint: Sprint }
  | { type: "review"; project: Project; sprint: Sprint }
  | { type: "detail" | "edit" | "move" | "links"; id: string }
  | { type: "note"; session: NoteSession; pause: boolean }
  | { type: "confirm"; confirm: Confirmation; back?: Panel };

export function App() {
  const [home, setHome] = useState<Home>();
  const [missing, setMissing] = useState(false);
  const [page, setPage] = useState<Page>("Home");
  const [panel, setPanel] = useState<Panel>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string>();
  const [notice, setNotice] = useState("");
  const [capacity, setCapacity] = useState<Confirmation>();
  const [captureProject, setCaptureProject] = useState<string>();
  const [resetBacklog, setResetBacklog] = useState(0);
  const [failure, setFailure] = useState<{ reason: unknown; retry: () => void }>();
  const error = failure?.reason;
  const [focus, setFocus] = useState<{ id: string; index?: number } | "page" | "sprint">();
  const working = useRef(false);
  const retry = useRef<{ key: string; request: Change } | undefined>(undefined);
  const content = useRef<HTMLElement>(null);
  const lastControl = useRef<HTMLElement>(null);
  const transferTrigger = useRef<HTMLButtonElement | null>(null);

  // A native file picker can outlive a render. Guard against a second request
  // synchronously as well as disabling interaction while the first is pending.
  const perform = useCallback(async function run(action: () => Promise<void>, status?: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProgress(status);
    setFailure(undefined);
    setNotice("");
    try {
      await action();
    } catch (reason) {
      setFailure({ reason: reason ?? "unavailable", retry: () => void run(action, status) });
    } finally {
      working.current = false;
      setBusy(false);
      setProgress(undefined);
    }
  }, []);

  // Making the workspace inert for a native picker blurs the invoking button.
  // Keep it through previews and retries, but never take focus from a dialog.
  function transfer(action: () => Promise<void>, status: string) {
    const trigger = document.activeElement;
    void perform(() => {
      if (!panel && trigger instanceof HTMLButtonElement) transferTrigger.current = trigger;
      return action();
    }, status);
  }

  // Wait for React Aria's modal cleanup to re-enable the background.
  useEffect(() => {
    if (busy || panel) return;
    const trigger = transferTrigger.current;
    transferTrigger.current = null;
    if (trigger?.isConnected && document.activeElement === document.body) trigger.focus();
  }, [busy, panel]);

  // Webviews can suspend the animation frame used by the dialog's focus
  // scope. Only step in if focus is still missing after the modal transition.
  useEffect(() => {
    if (busy || focus) return;
    const timer = window.setTimeout(() => {
      if (document.activeElement !== document.body) return;
      const dialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1);
      if (dialog)
        (dialog.querySelector<HTMLElement>("header button:enabled") ?? dialog).focus({ preventScroll: true });
      else if (lastControl.current?.isConnected) lastControl.current.focus({ preventScroll: true });
    }, 75);
    return () => window.clearTimeout(timer);
  }, [panel, captureProject, capacity, busy, focus]);

  const load = useCallback(
    () =>
      perform(async () => {
        try {
          setHome(await workspace.load());
          setMissing(false);
        } catch (reason) {
          setMissing(reason === "missingWorkspace");
          throw reason;
        }
        setPanel(undefined);
        setCaptureProject(undefined);
        retry.current = undefined;
      }),
    [perform],
  );

  useEffect(() => {
    if (isTauri()) void load();
  }, [load]);
  useEffect(() => {
    document.documentElement.dataset.theme = home?.appearance ?? "system";
  }, [home?.appearance]);

  const recent = home && locate(home, home.resumeId);
  const project = page === "Home" && recent ? recent.project : home?.projects[0];
  const selected = home && panel && "id" in panel ? locate(home, panel.id) : undefined;

  function show(next?: Panel) {
    setNotice("");
    setFailure(undefined);
    setPanel(next);
  }

  function navigate(target: Page) {
    show();
    setPage(target);
    setFocus("page");
  }

  function go(target: Page) {
    if (
      ["Backlog", "Board", "Sprint", "Roadmap", "Journal", "Insights"].includes(target) &&
      project &&
      project.id !== home?.projects[0]?.id
    ) {
      open(project, target);
    } else navigate(target);
  }

  function edit(existing?: Project) {
    show({ type: "project", project: existing });
  }
  function add() {
    if (project) show({ type: "create", project });
    else edit();
  }
  function inspect(task: Task) {
    show({ type: "detail", id: task.id });
  }

  function capture() {
    if (!project) return edit();
    setNotice("");
    setFailure(undefined);
    setCaptureProject(selected?.project.id ?? project.id);
  }

  function cancelCapture() {
    setCaptureProject(undefined);
    setFailure(undefined);
  }

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      !home ||
      working.current ||
      captureProject ||
      capacity ||
      event.altKey ||
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat
    )
      return;
    const command = event.ctrlKey || event.metaKey;
    if (
      command &&
      !event.shiftKey &&
      event.key.toLowerCase() === "n" &&
      (panel?.type === "detail" || (!panel && !document.querySelector('[role="dialog"]')))
    ) {
      event.preventDefault();
      capture();
      return;
    }
    if (panel || document.querySelector('[role="dialog"]')) return;
    if (!command) {
      if (
        (event.key === "?" || event.key === "F1") &&
        !(
          event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable]")
        )
      ) {
        event.preventDefault();
        show({ type: "shortcuts" });
      }
      return;
    }
    // Number-row shortcuts should work on layouts such as French AZERTY.
    const digit = /^Digit[1-9]$/.test(event.code) ? event.code.slice(-1) : event.key;
    const destination = pageKeys[Number(digit) - 1];
    if (!event.shiftKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      go("Search");
      document.querySelector<HTMLInputElement>("#global-search")?.select();
    } else if (event.shiftKey && event.key.toLowerCase() === "n") {
      event.preventDefault();
      edit();
    } else if (!event.shiftKey && destination) {
      event.preventDefault();
      go(destination);
    } else if (!event.shiftKey && (event.key === "," || event.code === "Comma")) {
      event.preventDefault();
      go("Settings");
    }
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => shortcut(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!notice || notice.startsWith("Backup saved")) return;
    const timer = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!panel && (failure || notice.startsWith("Backup saved"))) {
      content.current
        ?.querySelector(":scope > .notice, :scope > .alert")
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [failure, notice, panel]);

  useEffect(() => {
    document.title = home ? page + " · Agility" : "Agility";
  }, [page, !!home]);

  // Resolve the destination after the new page has rendered and any modal
  // has lifted the inert background. A move can reparent or hide the card.
  useEffect(() => {
    if (!focus || busy || panel || captureProject) return;
    const main = content.current;
    if (!main) return;
    const heading = main.querySelector<HTMLElement>(".content h1");
    const search = document.getElementById("global-search");
    if (focus === "page") {
      // Do this before another keypress can target a task or toolbar action.
      document.documentElement.scrollTop = 0;
      (search ?? heading ?? main).focus({ preventScroll: true });
      search?.scrollIntoView?.({ block: "nearest" });
      setFocus(undefined);
      return;
    }
    const restore = focus;
    const settle = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (!document.activeElement?.matches("input, textarea, select")) {
        let target: HTMLElement | null = null;
        if (restore !== "sprint") {
          target = document.getElementById("task-" + restore.id);
          if (!target && restore.index !== undefined) {
            const cards = main.querySelectorAll<HTMLElement>(
              ".task-card, .row-title, .sprint-task, .search-result",
            );
            target = cards[Math.min(restore.index, cards.length - 1)] ?? null;
          }
        }
        (target ?? search ?? heading ?? main).focus();
      }
      setFocus(undefined);
    };
    // Hidden desktop webviews can suspend animation frames.
    const frame = requestAnimationFrame(settle);
    const timer = window.setTimeout(settle, 80);
    const interrupt = () => setFocus(undefined);
    window.addEventListener("pointerdown", interrupt, true);
    window.addEventListener("keydown", interrupt, true);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", interrupt, true);
      window.removeEventListener("keydown", interrupt, true);
    };
  }, [focus, busy, panel, captureProject]);

  const errorView = failure && (
    <div className="alert" role="alert">
      <WarningCircle />
      <span>{messageFor(error)}</span>
      {error === "staleWorkspace" ? (
        <button type="button" onClick={() => void load()}>
          Reload
        </button>
      ) : captureProject ||
        (panel && ["project", "create", "edit", "move", "view", "links", "workflow"].includes(panel.type)) ? (
        <button type="submit">Retry</button>
      ) : (
        home && (
          <button type="button" onClick={failure.retry}>
            Retry
          </button>
        )
      )}
    </div>
  );
  const dialog = { busy, error: captureProject ? null : errorView, close };
  const transferStatus = !panel && progress && (
    <div className="notice" role="status">
      {progress}
    </div>
  );
  const restoreDialog =
    panel?.type === "history" ? (
      <RecoveryDialog {...dialog} copies={panel.copies} preview={(id) => restore(id, panel.copies)} />
    ) : (
      panel?.type === "restore" && (
        <RestoreDialog
          {...dialog}
          preview={panel.preview}
          current={home}
          back={panel.copies ? () => cancelPreview(panel.preview.token, panel.copies) : undefined}
          restore={() =>
            void perform(async () => {
              try {
                setHome(await workspace.restore(panel.preview.token));
              } catch (reason) {
                // A committed restore may have failed during readback. Never let
                // the user keep working from the previous workspace in that case.
                if (reason === "restoreUnconfirmed" || typeof reason !== "string") {
                  setHome(undefined);
                  setPanel(undefined);
                  setMissing(false);
                  setPage("Home");
                  throw "restoreUnconfirmed";
                }
                throw reason;
              }
              retry.current = undefined;
              setMissing(false);
              navigate("Home");
              setNotice(
                home
                  ? "Workspace restored. The previous workspace is available in Settings."
                  : "Workspace recovered.",
              );
            })
          }
        />
      )
    );

  if (!home) {
    return (
      <main className="welcome startup" aria-busy={busy}>
        <img src="/sapphire-bird.png" alt="" />
        {!isTauri() ? (
          <>
            <h1>Open Agility on your desktop</h1>
            <p>Your workspace is available in the desktop app.</p>
          </>
        ) : missing ? (
          <>
            <h1>Your workspace file is missing</h1>
            <p>Put the original file back and try again, or restore a verified backup.</p>
            {!panel && error !== "missingWorkspace" && errorView}
            {transferStatus}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => restore()}>
                Restore backup
              </button>
              <button className="secondary" disabled={busy} onClick={history}>
                Recovery history
              </button>
              <button className="secondary" disabled={busy} onClick={() => void load()}>
                Try again
              </button>
            </div>
            {restoreDialog}
          </>
        ) : error !== undefined ? (
          <>
            <h1>
              {error === "restoreUnconfirmed" ? "Check your workspace" : "Couldn’t open your workspace"}
            </h1>
            {errorView}
            <button className="primary" disabled={busy} onClick={() => void load()}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Opening Agility…</p>
        )}
      </main>
    );
  }

  const current = home;

  function change(payload: unknown): Change {
    const key = JSON.stringify([current.version, payload]);
    if (retry.current?.key !== key) {
      retry.current = { key, request: { version: current.version, operationId: crypto.randomUUID() } };
    }
    return retry.current.request;
  }

  const openDialog = (render: ToolDialog) => show({ type: "tool", render });
  const saveTool: ToolDialogProps["save"] = (action, notice, after) => {
    void perform(async () => {
      const updated = await workspace.task(change(action), action);
      retry.current = undefined;
      setHome(updated);
      setPanel(undefined);
      setNotice(notice);
      after?.(updated);
    });
  };

  function chooseRepository(project: Project, disconnect: boolean) {
    void perform(async () => {
      const updated = await workspace.chooseRepository(
        change({ repository: project.id, disconnect }),
        project.id,
        disconnect,
      );
      retry.current = undefined;
      if (!updated) return;
      setHome(updated);
      setNotice(disconnect ? "Git disconnected. Task links kept." : "Local repository connected.");
    });
  }

  function save(input: ProjectInput) {
    void perform(async () => {
      const updated = await workspace.save(change(input), input);
      setHome(updated);
      retry.current = undefined;
      if (!input.id) navigate(updated.resumeId ? "Board" : "Home");
      else setPanel(undefined);
      setNotice(input.id ? "Project updated." : "Project created.");
    });
  }

  function saveView(editor: ViewEditor, name: string) {
    const action: TaskAction = { type: "saveView", id: editor.view?.id, name, filters: editor.filters };
    void perform(async () => {
      const updated = await workspace.task(change(action), action);
      const saved = updated.views.find((v) => v.name === name);
      if (!saved) throw "staleWorkspace";
      setHome(updated);
      retry.current = undefined;
      setPanel(undefined);
      editor.saved(saved);
      setNotice("View saved.");
    });
  }
  function removeView(view: SavedView) {
    confirm({
      title: "Delete view?",
      message: (
        <>
          Delete <strong>{view.name}</strong> from saved views? All tasks and labels will stay in place.
        </>
      ),
      button: "Delete view",
      accept: () => submit({ type: "removeView", id: view.id }),
    });
  }

  // Keep the source form mounted while the limit warning is open, including
  // a quick capture nested inside a partially edited checklist.
  function checkCapacity(action: BoardAction, proceed: () => void) {
    const warnings = limitWarnings(current, action);
    if (!warnings.length) return false;
    setCapacity({
      title: warnings.length === 1 ? "Exceed column limit?" : "Exceed column limits?",
      message:
        "This change would put more tasks in a column than planned. You can continue once and keep the limits in place.",
      items: warnings,
      button: "Allow this change",
      cancelLabel: "Go back",
      accept: () => {
        setCapacity(undefined);
        proceed();
      },
    });
    return true;
  }

  function saveCapture(projectId: string, title: string, proceedLimit = false) {
    const action: TaskAction = {
      type: "add",
      projectId,
      ...(proceedLimit ? { proceedLimit } : {}),
      details: { title, description: "", kind: "idea", priority: "normal" },
    };
    if (checkCapacity(action, () => saveCapture(projectId, title, true))) return;
    void perform(async () => {
      const updated = await workspace.task(change(action), action);
      retry.current = undefined;
      setHome(updated);
      setCaptureProject(undefined);
      const destination = updated.projects.find((p) => p.id === projectId);
      const task = destination && column(destination, "backlog").at(-1);
      if (task && destination)
        setNotice(task.code + " added to " + defaultName(destination, "backlog") + ".");
    });
  }

  function open(item: Project, target: Page = "Board") {
    void perform(async () => {
      setHome(await workspace.open(change(item.id), item.id));
      retry.current = undefined;
      navigate(target);
    });
  }

  function history() {
    transfer(async () => {
      setPanel({ type: "history", copies: await workspace.recovery() });
    }, "Loading recovery history…");
  }

  function restore(recoveryId?: string, copies?: RecoveryCopy[]) {
    transfer(async () => {
      const preview = await workspace.preview(home?.version ?? null, recoveryId);
      if (preview) setPanel({ type: "restore", preview, copies });
    }, "Checking backup…");
  }

  function cancelPreview(token: string, copies?: RecoveryCopy[]) {
    void perform(async () => {
      await workspace.cancel(token);
      setPanel(copies ? { type: "history", copies } : undefined);
    });
  }

  function close() {
    if (working.current) return;
    if (panel?.type === "restore") {
      cancelPreview(panel.preview.token);
    } else {
      if (panel?.type === "links") show({ type: "detail", id: panel.id });
      else if (panel?.type === "create" && panel.parent) inspect(panel.parent);
      else show(panel?.type === "confirm" ? panel.back : undefined);
    }
  }

  function confirm(details: Confirmation) {
    show({ type: "confirm", confirm: details, back: panel?.type === "confirm" ? panel.back : panel });
  }

  function saveSprint(action: SprintAction) {
    void perform(async () => {
      const updated = await workspace.sprint(change(action), action);
      setHome(updated);
      retry.current = undefined;
      setPanel(undefined);
      setFocus("sprint");
      if (action.type === "review") {
        setNotice(
          action.end
            ? "Sprint ended. Review saved."
            : hasReview(action.assessment)
              ? "Review draft saved."
              : "Review draft cleared.",
        );
      } else if (action.type === "logSession") setNotice("Work session logged.");
      else if (action.type === "removeSession") setNotice("Work session removed.");
      else if (action.type === "discard") setNotice("Sprint draft discarded.");
      else if (!action.start) setNotice("Sprint draft saved.");
      else
        setNotice(
          project && currentSprint(project)?.startedAt != null ? "Sprint updated." : "Sprint started.",
        );
    });
  }

  function removeSession(projectId: string, sprint: Sprint, entry: WorkSession) {
    confirm({
      title: "Remove session?",
      message: (
        <>
          Remove session {sprint.sessions.length - sprint.sessions.indexOf(entry)}, logged on{" "}
          <strong>
            <SessionTime entry={entry} />
          </strong>{" "}
          from Sprint {sprint.number}?{entry.note && " This will also remove its session note."} The session
          count will go down by one.
        </>
      ),
      button: "Remove session",
      accept: () => saveSprint({ type: "removeSession", projectId, id: sprint.id, sessionId: entry.id }),
    });
  }

  function finishSprint(item: Project, sprint: Sprint) {
    if (sprint.startedAt !== null) {
      show({ type: "review", project: item, sprint });
      return;
    }
    confirm({
      title: "Discard plan?",
      message: (
        <>
          Discard the draft for <strong>{sprint.goal}</strong>? The tasks will stay on your board.
        </>
      ),
      button: "Discard plan",
      accept: () => saveSprint({ type: "discard", projectId: item.id, id: sprint.id }),
    });
  }

  function archiveProject(item: Project, archived: boolean) {
    const apply = () =>
      void perform(async () => {
        setHome(await workspace.archiveProject(change({ project: item.id, archived }), item.id, archived));
        retry.current = undefined;
        setPanel(undefined);
        setNotice(archived ? "Project archived." : "Project restored.");
      });
    if (!archived) return apply();
    confirm({
      title: "Archive project?",
      message: (
        <>
          Move <strong>{item.name}</strong> to Archived? All tasks, positions and notes will stay with the
          project.
        </>
      ),
      button: "Archive project",
      accept: apply,
    });
  }

  function archiveTask(task: Task) {
    const apply = () => submit({ type: "archive", id: task.id, archived: !task.archived });
    if (task.archived) return apply();
    const owner = locate(current, task.id)?.project;
    const plan = owner && currentSprint(owner);
    const included = plan?.items.some((item) => item.taskId === task.id);
    confirm({
      title: "Archive task?",
      message: (
        <>
          <strong>{task.title}</strong> will leave the board
          {included && (plan?.startedAt == null ? " and your sprint draft" : " and the active sprint")}. You
          can restore it from the backlog.
        </>
      ),
      button: "Archive task",
      accept: apply,
    });
  }

  function discard(task: Task) {
    confirm({
      title: "Discard draft?",
      message: (
        <>
          Remove the unfinished changes to{" "}
          <strong>
            {task.code} · {task.title}
          </strong>
          ? The last saved note will stay as it is.
        </>
      ),
      button: "Discard draft",
      accept: () => submit({ type: "discardDraft", id: task.id }),
    });
  }

  function note(task: Task, pause = false) {
    void perform(async () => {
      const session = await NoteSession.open(current.version, task);
      show({ type: "note", session, pause });
    });
  }

  function submit(action: TaskAction, onSaved?: () => void) {
    if (
      affectsBoard(action) &&
      checkCapacity(action, () => submit({ ...action, proceedLimit: true }, onSaved))
    )
      return;
    const id = "id" in action ? (action.id ?? "") : "";
    const index = Array.from(
      document.querySelectorAll(".task-card,.row-title,.sprint-task,.search-result"),
    ).findIndex((card) => card.id === "task-" + id);
    void perform(async () => {
      let updated: Home;
      try {
        updated = await workspace.task(change(action), action);
      } catch (reason) {
        if (
          reason === "blockedTask" &&
          (action.type === "move" || action.type === "resume") &&
          !action.proceedBlocked
        ) {
          const entry = locate(current, action.id);
          if (!entry) throw "staleWorkspace";
          const target =
            action.type === "resume"
              ? "resume it"
              : "move it to " +
                (entry.project.columns.find((c) => c.id === (action.columnId ?? action.stage))?.name ??
                  stageNames[action.stage]);
          confirm({
            title: "Continue with blocked work?",
            button: "Proceed anyway",
            cancelLabel: "Go back",
            message: (
              <>
                <strong>
                  {entry.task.code} · {entry.task.title}
                </strong>{" "}
                still has blockers. If you {target}, its dependencies and blocker notes will stay in place.
              </>
            ),
            items: blockers(entry.project, entry.task),
            accept: () => submit({ ...action, proceedBlocked: true }),
          });
          return;
        }
        if (
          reason === "pendingChecks" &&
          action.type === "move" &&
          action.stage === "done" &&
          !action.skipPending
        ) {
          const item = locate(current, action.id);
          if (!item) throw "staleWorkspace";
          const remaining = pendingChecks(item.project, item.task);
          confirm({
            title: "Finish with open checks?",
            button: "Skip remaining and mark done",
            cancelLabel: "Go back",
            message: (
              <>
                <strong>
                  {item.task.code} · {item.task.title}
                </strong>{" "}
                has {remaining.length === 1 ? "one open check" : remaining.length + " open checks"}. Finishing
                now will record {remaining.length === 1 ? "it" : "them"} as skipped.
              </>
            ),
            items: remaining,
            accept: () => submit({ ...action, skipPending: true }),
          });
          return;
        }
        if (reason === "focusConflict" && (action.type === "move" || action.type === "resume")) {
          const from = locate(current, current.focusId)?.task;
          const to = locate(current, action.id)?.task;
          if (!from || !to) throw "staleWorkspace";
          confirm({
            title: "Switch tasks?",
            button: "Switch tasks",
            cancelLabel: "Stay here",
            message: (
              <>
                Pause{" "}
                <strong>
                  {from.code} · {from.title}
                </strong>{" "}
                and focus on{" "}
                <strong>
                  {to.code} · {to.title}
                </strong>
                ? The current task will keep its column and notes.
              </>
            ),
            accept: () => submit({ ...action, confirmFocus: from.id }),
          });
          return;
        }
        throw reason;
      }
      retry.current = undefined;
      setHome(updated);
      if (
        action.type === "setCriterion" ||
        action.type === "setCheck" ||
        action.type === "saveCheck" ||
        action.type === "removeCheck" ||
        action.type === "applyDefinition"
      ) {
        onSaved?.();
        return;
      }
      setPanel(undefined);
      switch (action.type) {
        case "add": {
          const saved = updated.projects.find((p) => p.id === action.projectId);
          const task = saved && column(saved, "backlog").at(-1);
          if (task && saved) {
            const outsidePlan = page === "Sprint" && saved && currentSprint(saved);
            setNotice(
              task.code +
                " added to " +
                defaultName(saved, "backlog") +
                "." +
                (outsidePlan ? " Edit the plan to include it." : ""),
            );
            if (panel?.type === "create" && panel.parent && task.plan.parentId === panel.parent.id) {
              setPanel({ type: "detail", id: panel.parent.id });
              break;
            }
            if (page === "Backlog") setResetBacklog((value) => value + 1);
            if (page === "Home" && !recent && firstTask(saved)) setFocus("page");
            else if (page !== "Home" || !recent)
              setFocus({ id: task.id, index: page === "Sprint" ? undefined : 0 });
          }
          break;
        }
        case "move": {
          const moved = locate(updated, action.id);
          if (moved) {
            const group = column(moved.project, columnKey(moved.task));
            const position = group.findIndex((item) => item.id === action.id) + 1;
            const released =
              action.stage === "done" && locate(current, action.id)?.task.stage !== "done"
                ? becomesAvailable(moved.project, moved.task)
                : [];
            setNotice(
              [
                moved.task.code,
                columnName(moved.project, moved.task),
                position + " of " + group.length,
                released.length
                  ? "Now available · " +
                    released
                      .slice(0, 3)
                      .map((t) => t.code)
                      .join(", ") +
                    (released.length > 3 ? " and " + (released.length - 3) + " more" : "")
                  : "",
              ]
                .filter(Boolean)
                .join(" · "),
            );
            if (
              page === "Home" &&
              !recent &&
              project &&
              firstTask(project)?.id === action.id &&
              updated.focusId === action.id
            )
              setFocus("page");
            else setFocus({ id: action.id, index: Math.max(0, index) });
          }
          break;
        }
        case "resume":
          navigate("Board");
          setFocus({ id: action.id });
          setPanel({ type: "detail", id: action.id });
          break;
        case "edit":
          setNotice("Task updated.");
          setFocus({ id, index: Math.max(0, index) });
          break;
        case "archive":
          setNotice(
            action.archived
              ? "Task archived."
              : "Task restored to " + defaultName(locate(updated, id)!.project, "backlog") + ".",
          );
          setFocus({ id, index: Math.max(0, index) });
          break;
        case "configureBoard":
          setNotice("Board updated.");
          break;
        case "setLinks":
          setPanel({ type: "detail", id: action.id });
          setNotice("Dependencies and blockers saved.");
          break;
        case "removeView":
          setNotice("View deleted.");
          break;
        case "discardDraft":
          setNotice("Draft discarded.");
      }
    });
  }

  const projectProps = { home, create: () => edit(), edit, open, archive: archiveProject };
  const board: (BoardProps & { onAdd: () => void }) | undefined = project && {
    project,
    selected: project.resumeId ?? undefined,
    reveal: typeof focus === "object" ? focus.id : undefined,
    onOpen: inspect,
    onAdd: add,
    onMove: (task, stage, before, columnId) => submit({ type: "move", id: task.id, stage, before, columnId }),
    onMoveDialog: (task) => show({ type: "move", id: task.id }),
  };

  return (
    <div
      className="workspace"
      onFocusCapture={(event) => {
        // Portal dialogs share the React tree, but have their own focus scope.
        if (event.currentTarget.contains(event.target)) lastControl.current = event.target;
      }}
    >
      <button className="skip" disabled={busy} onClick={() => setFocus("page")}>
        Skip to content
      </button>
      <Navigation page={page} go={go} busy={busy} shortcuts={() => show({ type: "shortcuts" })} />
      <main ref={content} aria-label={page} tabIndex={-1} aria-busy={busy}>
        <Toolbar
          page={page}
          project={project}
          projects={home.projects}
          busy={busy}
          failed={!!failure}
          notice={!panel && !notice.startsWith("Backup saved") ? notice : ""}
          capture={capture}
          create={() => edit()}
          open={(item) =>
            open(
              item,
              page === "Sprint" || page === "Roadmap" || page === "Journal" || page === "Insights"
                ? page
                : "Board",
            )
          }
          add={add}
        />
        {!panel && !captureProject && errorView}
        {transferStatus}
        {notice.startsWith("Backup saved") && !panel && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button className="icon" onClick={() => setNotice("")} aria-label="Dismiss">
              <X />
            </button>
          </div>
        )}
        <div className="content" inert={busy && !panel}>
          {page === "Projects" ? (
            <Projects {...projectProps} />
          ) : page === "Settings" ? (
            <Settings
              home={home}
              restore={() => restore()}
              recover={history}
              review={note}
              discard={discard}
              appearance={(value) => void perform(async () => setHome(await workspace.appearance(value)))}
              backup={() =>
                transfer(async () => {
                  const path = await workspace.backup();
                  if (path) setNotice("Backup saved to " + path);
                }, "Creating and checking backup…")
              }
            />
          ) : page === "Search" ? (
            <SearchPage
              home={home}
              inspect={inspect}
              move={(task) => show({ type: "move", id: task.id })}
              edit={(editor) => show({ type: "view", editor })}
              remove={removeView}
            />
          ) : !board || !project ? (
            <Welcome
              create={projectProps.create}
              restore={() => restore()}
              archived={home.archivedProjects.length ? () => go("Projects") : undefined}
            />
          ) : page === "Roadmap" ? (
            <Roadmap key={project.id} project={project} inspect={inspect} openDialog={openDialog} />
          ) : page === "Journal" ? (
            <Journal
              key={project.id}
              project={project}
              inspect={inspect}
              openDialog={openDialog}
              choose={(disconnect) => chooseRepository(project, disconnect)}
              link={(link, linked) =>
                saveTool(
                  { type: "gitLink", projectId: project.id, link, linked },
                  linked ? "Git link saved." : "Git link removed.",
                )
              }
            />
          ) : page === "Insights" ? (
            <Insights key={project.id} project={project} inspect={inspect} openDialog={openDialog} />
          ) : page === "Sprint" ? (
            <SprintPage
              key={project.id}
              project={project}
              onOpen={inspect}
              reveal={board.reveal}
              onMoveDialog={board.onMoveDialog}
              plan={() => show({ type: "sprint", project })}
              log={(sprint) => show({ type: "session", projectId: project.id, sprint })}
              remove={(sprint, entry) => removeSession(project.id, sprint, entry)}
              finish={(sprint) => finishSprint(project, sprint)}
              add={add}
            />
          ) : page === "Backlog" ? (
            <Backlog key={project.id + "-" + resetBacklog} {...board} onRestore={archiveTask} />
          ) : page === "Board" ? (
            <>
              <header className="page-head board-head">
                <h1 tabIndex={-1}>Project board</h1>
                <div className="board-actions">
                  <span>{countLabel(project.openCount)}</span>
                  <button className="secondary" onClick={() => show({ type: "workflow", project })}>
                    <SlidersHorizontal aria-hidden />
                    Customize board
                  </button>
                </div>
              </header>
              <SprintStrip project={project} open={() => go("Sprint")} />
              <Board {...board} />
            </>
          ) : (
            <ProjectHome
              {...projectProps}
              current={project}
              task={recent?.task}
              add={add}
              openDialog={openDialog}
              openBoard={() => go("Board")}
              openBacklog={() => go("Backlog")}
              sprint={<SprintStrip project={project} open={() => go("Sprint")} />}
              showAll={() => go("Projects")}
              inspect={inspect}
              start={(task) => submit({ type: "move", id: task.id, stage: "in_progress" })}
              resume={(task) => submit({ type: "resume", id: task.id })}
              note={note}
              discard={discard}
            >
              <Board {...board} compact />
            </ProjectHome>
          )}
        </div>
      </main>
      {panel?.type === "project" && <ProjectDialog {...dialog} project={panel.project} save={save} />}
      {panel?.type === "view" && (
        <ViewDialog
          {...dialog}
          view={panel.editor.view}
          changed={() => setFailure(undefined)}
          save={(name) => saveView(panel.editor, name)}
        />
      )}
      {panel?.type === "tool" &&
        panel.render({ ...dialog, save: saveTool, changed: () => setFailure(undefined) })}
      {panel?.type === "workflow" && (
        <WorkflowDialog
          {...dialog}
          project={panel.project}
          save={submit}
          changed={() => setFailure(undefined)}
        />
      )}
      {panel?.type === "shortcuts" && <Shortcuts {...dialog} />}
      {panel?.type === "sprint" && (
        <SprintDialog
          {...dialog}
          project={panel.project}
          save={saveSprint}
          clearError={() => setFailure(undefined)}
        />
      )}
      {panel?.type === "review" && (
        <SprintReview
          {...dialog}
          project={panel.project}
          sprint={panel.sprint}
          save={(assessment, end) =>
            saveSprint({ type: "review", projectId: panel.project.id, id: panel.sprint.id, assessment, end })
          }
          clearError={() => setFailure(undefined)}
        />
      )}
      {panel?.type === "session" && (
        <LogSessionDialog
          {...dialog}
          sprint={panel.sprint}
          save={(note) =>
            saveSprint({ type: "logSession", projectId: panel.projectId, id: panel.sprint.id, note })
          }
          clearError={() => setFailure(undefined)}
        />
      )}
      {panel?.type === "confirm" && <ConfirmDialog {...dialog} confirm={panel.confirm} />}
      {panel?.type === "create" && (
        <TaskForm {...dialog} project={panel.project} parent={panel.parent} submit={submit} />
      )}
      {panel?.type === "links" && selected && (
        <LinksDialog {...dialog} {...selected} save={submit} changed={() => setFailure(undefined)} />
      )}
      {panel?.type === "edit" && selected && <TaskForm {...dialog} {...selected} submit={submit} />}
      {panel?.type === "move" && selected && <MoveForm {...dialog} {...selected} submit={submit} />}
      {panel?.type === "detail" && selected && (
        <TaskDetail
          key={selected.task.id}
          inspect={inspect}
          addChild={() => show({ type: "create", project: selected.project, parent: selected.task })}
          {...dialog}
          {...selected}
          submit={submit}
          focused={selected.task.id === home.focusId}
          capture={capture}
          receipt={notice}
          clearError={() => setFailure(undefined)}
          open={(type) => show({ type, id: selected.task.id })}
          archive={() => archiveTask(selected.task)}
          note={(pause) => note(selected.task, pause)}
          discard={() => discard(selected.task)}
        />
      )}
      {panel?.type === "note" && (
        <NoteDialog
          session={panel.session}
          pause={panel.pause}
          done={(updated, intent) => {
            setHome(updated);
            retry.current = undefined;
            setPanel(undefined);
            if (intent.type === "save") {
              if (intent.pause) navigate("Home");
              setNotice(
                intent.pause
                  ? "Task paused."
                  : intent.note.type === "clear"
                    ? "Note cleared."
                    : intent.note.type === "replace"
                      ? "Note saved."
                      : "Note unchanged.",
              );
            } else if (intent.type === "discard") setNotice("Draft discarded.");
            else if (locate(updated, panel.session.task.id)?.task.draft) setNotice("Draft kept locally.");
          }}
        />
      )}
      {captureProject && (
        <QuickCapture
          busy={busy}
          error={errorView}
          close={cancelCapture}
          changed={() => setFailure(undefined)}
          projects={home.projects}
          initial={captureProject}
          save={saveCapture}
        />
      )}
      {capacity && (
        <ConfirmDialog close={() => setCapacity(undefined)} error={null} busy={false} confirm={capacity} />
      )}
      {restoreDialog}
    </div>
  );
}
