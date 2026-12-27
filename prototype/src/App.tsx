import { useEffect, useRef, useState } from "react";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import {
  ArrowRight,
  CaretDown,
  Check,
  FolderSimple,
  GearSix,
  House,
  Kanban,
  Plus,
  PlusSquare,
  Stack,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { Backlog, Board, type BoardProps } from "./Board";
import {
  Foot,
  MoveForm,
  NoteForm,
  ProjectForm,
  Sheet,
  TaskDetail,
  TaskForm,
  type Panel,
} from "./Dialogs";
import { Home, Projects, Restore, Settings, Welcome, type Snapshot, type Theme } from "./Pages";
import { sampleWorkspace } from "./sample";
import {
  active,
  beginsFocus,
  change,
  column,
  emptyNote,
  findTask,
  nextId,
  openCount,
  projectCode,
  sameNote,
  suggestion,
  type Action,
  type Note,
  type Project,
  type Stage,
  type Task,
  type Workspace,
} from "./workspace";

const pages = { Home: House, Projects: FolderSimple, Backlog: Stack, Board: Kanban, Settings: GearSix };
type Page = keyof typeof pages;
const pageNames = Object.keys(pages) as Page[];

function Navigation({ page, go }: { page: Page; go: (page: Page) => void }) {
  return (
    <nav className="rail" aria-label="Workspace">
      <div className="mark">
        <img src="/sapphire-bird.png" alt="Agility" />
      </div>
      {pageNames.map((name) => {
        const Icon = pages[name];
        return (
          <button key={name} aria-current={page === name ? "page" : undefined} onClick={() => go(name)}>
            <Icon aria-hidden />
            {name}
          </button>
        );
      })}
    </nav>
  );
}

export function App() {
  const [w, setWorkspace] = useState<Workspace>(() => sampleWorkspace());
  const [page, setPage] = useState<Page>("Home");
  const [theme, setTheme] = useState<Theme>("Light");
  const [panel, setPanel] = useState<Panel>();
  const [message, setMessage] = useState("");
  const [failNext, setFailNext] = useState(false);
  const [failure, setFailure] = useState<{ retry: () => void }>();
  const [copies, setCopies] = useState<Snapshot[]>(() => [
    { title: "Sample backup", time: Date.now() - 86_400_000, workspace: sampleWorkspace() },
  ]);
  const draft = useRef<Note | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const projects = active(w);
  const recent = suggestion(projects);
  const project = page === "Home" && recent ? recent.project : projects[0];
  const task = panel && "id" in panel ? findTask(w, panel.id) : undefined;
  const focus = findTask(w, w.focus);
  const drafts = w.projects.flatMap((p) => p.tasks.filter((t) => t.draft));
  function notice(text: string) {
    window.clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(""), 3400);
  }
  function go(next: Page) {
    setFailure(undefined);
    setMessage("");
    setPanel(undefined);
    if (project && (next === "Board" || next === "Backlog")) {
      setWorkspace(change(w, { kind: "visit", id: project.id }));
    }
    setPage(next);
    window.scrollTo(0, 0);
  }
  function visit(p: Project) {
    go("Board");
    setWorkspace(change(w, { kind: "visit", id: p.id }));
  }
  function editProject(p?: Project) {
    setPanel({ kind: "project", project: p });
  }
  function openTask(t: Task) {
    setFailure(undefined);
    setPanel({ kind: "detail", id: t.id });
  }
  function openNote(t: Task, pause = false) {
    draft.current = undefined;
    setPanel({ kind: pause ? "pause" : "note", id: t.id });
  }
  function saveDraft(t: Task, value: Note) {
    const changed = !sameNote(t.note ?? emptyNote, value);
    setWorkspace(change(w, { kind: "draft", id: t.id, draft: changed ? value : undefined }));
    setPanel(undefined);
    setFailure(undefined);
    if (changed) notice("Draft kept in this tab");
  }
  function cancel() {
    if ((panel?.kind === "note" || panel?.kind === "pause") && task && draft.current) {
      saveDraft(task, draft.current);
      return;
    }
    setFailure(undefined);
    setPanel(panel?.kind === "confirm" ? panel.back : undefined);
  }

  function runSave(success: () => void) {
    if (failNext) {
      setFailNext(false);
      setFailure({
        retry: () => {
          setFailure(undefined);
          success();
        },
      });
    } else {
      setFailure(undefined);
      success();
    }
  }

  function commit(action: Action, after?: (updated: Workspace) => void, accepted = false) {
    const target = "id" in action ? findTask(w, action.id) : undefined;
    if (!accepted && target && focus && focus.id !== target.id && beginsFocus(target, action)) {
      setPanel({
        kind: "confirm",
        title: "Switch tasks?",
        label: "Switch tasks",
        cancel: "Stay here",
        description:
          "Pause “" +
          focus.title +
          "” and focus on “" +
          target.title +
          "”? Your current note and column will stay as they are.",
        accept: () => commit(action, after, true),
        back: panel,
      });
      return;
    }
    runSave(() => {
      const updated = change(w, action);
      setWorkspace(updated);
      setPanel(undefined);
      after?.(updated);
    });
  }

  function move(t: Task, stage: Stage, index?: number) {
    commit({ kind: "move", id: t.id, stage, index }, (updated) => {
      const group = column(
        updated.projects.find((p) => p.id === project.id)!,
        stage,
      );
      const position = group.findIndex((item) => item.id === t.id) + 1;
      notice(t.id + " · " + stage + " · " + position + " of " + group.length);
      requestAnimationFrame(() => document.getElementById("task-" + t.id)?.focus());
    });
  }

  function resume(t: Task) {
    commit({ kind: "resume", id: t.id }, (updated) => {
      setWorkspace(change(updated, { kind: "visit", id: project.id }));
      setPage("Board");
      window.scrollTo(0, 0);
      openTask(t);
    });
  }

  function archiveTask(t: Task) {
    const apply = () =>
      commit({ kind: "archive", id: t.id, archived: !t.archived }, () =>
        notice(t.archived ? "Task restored to Backlog" : "Task archived"),
      );
    if (t.archived) return apply();
    setPanel({
      kind: "confirm",
      title: "Archive task?",
      description: "“" + t.title + "” will leave the board. You can restore it from the backlog.",
      label: "Archive task",
      accept: apply,
      back: panel,
    });
  }

  function archiveProject(p: Project) {
    const apply = () =>
      commit({ kind: "archiveProject", id: p.id, archived: !p.archived }, () =>
        notice(p.archived ? "Project restored" : "Project archived"),
      );
    if (p.archived) return apply();
    setPanel({
      kind: "confirm",
      title: "Archive project?",
      description:
        "“" +
        p.name +
        "” has " +
        openCount(p) +
        (openCount(p) === 1 ? " open task. " : " open tasks. ") +
        "You can restore the project with its tasks and notes from Archived.",
      label: "Archive project",
      accept: apply,
    });
  }

  function replacePreview(empty: boolean) {
    setPanel({
      kind: "confirm",
      title: empty ? "Start empty?" : "Load sample projects?",
      description:
        "This replaces the current preview. A copy of your workspace will stay available under Restore backup in this tab.",
      label: empty ? "Start empty" : "Load samples",
      accept: () => {
        saveCopy("Before preview reset");
        setWorkspace(empty ? { projects: [] } : sampleWorkspace());
        setFailNext(false);
        go("Home");
      },
    });
  }
  function saveCopy(title: string) {
    setCopies([{ workspace: w, time: Date.now(), title }, ...copies]);
  }
  function restore(s: Snapshot) {
    runSave(() => {
      saveCopy("Before restore");
      setWorkspace(s.workspace);
      go("Home");
      notice("Workspace restored in this tab");
    });
  }

  const boardProps: BoardProps = {
    project,
    selected: suggestion(project ? [project] : [])?.task.id,
    onOpen: openTask,
    onMove: move,
    onMoveDialog: (t) => setPanel({ kind: "move", id: t.id }),
  };
  const add = () => setPanel({ kind: "create" });
  const welcome = <Welcome create={() => editProject()} restore={() => setPanel({ kind: "restore" })} />;

  function content() {
    if (page === "Settings")
      return (
        <Settings
          theme={theme}
          choose={setTheme}
          snapshots={copies}
          drafts={drafts}
          review={(t) => openNote(t)}
          backup={() =>
            runSave(() => {
              saveCopy("Workspace backup");
              notice("Backup created in this tab");
            })
          }
          restore={() => setPanel({ kind: "restore" })}
          loadDemo={() => replacePreview(false)}
          startEmpty={() => replacePreview(true)}
          failNext={failNext}
          setFailNext={setFailNext}
        />
      );
    if (page === "Projects")
      return <Projects workspace={w} visit={visit} edit={editProject} archive={archiveProject} />;
    if (!project) return welcome;
    if (page === "Backlog")
      return <Backlog key={project.id} {...boardProps} onRestore={archiveTask} onAdd={add} />;
    if (page === "Board")
      return (
        <>
          <div className="page-head board-head">
            <h1>Project board</h1>
            <span>
              {openCount(project)} open {openCount(project) === 1 ? "task" : "tasks"}
            </span>
          </div>
          <div className="board-tools">
            <span>
              Drag a card or press <kbd>M</kbd> to move it.
            </span>
            <span>
              <kbd>Alt</kbd> + arrow keys to reorder or change columns.
            </span>
          </div>
          <Board {...boardProps} onAdd={add} />
        </>
      );
    const t = recent?.task;
    return (
      <Home
        task={t}
        focused={!!t && t.id === w.focus}
        resume={() => t && resume(t)}
        pause={() => t && openNote(t, true)}
        edit={() => t && openNote(t)}
        inspect={() => t && openTask(t)}
        openBoard={() => go("Board")}
        discard={() => t && saveDraft(t, t.note ?? emptyNote)}
      >
        <Board {...boardProps} compact onAdd={add} />
        {projects.length > 1 && (
          <section className="recents">
            <h2>Recent projects</h2>
            {projects.slice(0, 4).map((p) => (
              <button key={p.id} onClick={() => visit(p)}>
                <strong>{p.name}</strong>
                <span>{p.goal}</span>
                <small>
                  {openCount(p)} open {openCount(p) === 1 ? "task" : "tasks"}
                </small>
                <ArrowRight />
              </button>
            ))}
          </section>
        )}
      </Home>
    );
  }

  const failureUI = failure && (
    <div className="failure" role="alert">
      <WarningCircle aria-hidden />
      <span>Couldn’t save. Your previous work is unchanged.</span>
      <button className="text-action" onClick={failure.retry}>
        Retry
      </button>
      <button className="icon" aria-label="Dismiss error" onClick={() => setFailure(undefined)}>
        <X />
      </button>
    </div>
  );

  function modal(p: Panel) {
    const wrap = (title: string, body: React.ReactNode) => (
      <Sheet key={p.kind} title={title} onClose={cancel} error={failureUI}>
        {body}
      </Sheet>
    );
    if (p.kind === "project")
      return wrap(
        p.project ? "Edit project" : "New project",
        <ProjectForm
          project={p.project}
          cancel={cancel}
          save={(name, goal) => {
            const id = p.project?.id ?? projectCode(w, name);
            commit({ kind: "project", id, name, goal }, () => {
              if (!p.project) setPage("Board");
              notice(p.project ? "Project updated" : "Project created");
            });
          }}
        />,
      );
    if (p.kind === "create")
      return wrap(
        "New task",
        <TaskForm
          project={project}
          cancel={cancel}
          save={(details) =>
            commit({ kind: "add", project: project.id, details }, () =>
              notice(nextId(project) + " added to Backlog"),
            )
          }
        />,
      );
    if (p.kind === "restore")
      return wrap("Restore backup", <Restore snapshots={copies} restore={restore} cancel={cancel} />);
    if (p.kind === "confirm")
      return wrap(
        p.title,
        <>
          <p>{p.description}</p>
          <Foot label={p.label} cancel={p.cancel} onCancel={cancel} onClick={p.accept} />
        </>,
      );
    if (!task) return null;
    if (p.kind === "edit")
      return wrap(
        "Edit task",
        <TaskForm
          task={task}
          project={project}
          cancel={() => openTask(task)}
          save={(details) =>
            commit({ kind: "edit", id: task.id, details }, () => notice("Task updated"))
          }
        />,
      );
    if (p.kind === "move")
      return wrap(
        "Move task",
        <MoveForm
          task={task}
          project={project}
          move={(stage, index) => move(task, stage, index)}
          cancel={cancel}
        />,
      );
    if (p.kind === "note" || p.kind === "pause") {
      const pause = p.kind === "pause";
      return wrap(
        pause ? "Pause task" : task.draft ? "Continue draft" : "Resume note",
        <NoteForm
          task={task}
          pause={pause}
          save={(note) =>
            commit({ kind: "note", id: task.id, note, pause }, () => {
              if (pause) {
                setPage("Home");
                window.scrollTo(0, 0);
              }
              notice(pause ? "Task paused" : "Note saved");
            })
          }
          onDraft={(value) => {
            draft.current = value;
          }}
          cancel={(value) => saveDraft(task, value)}
          discard={() => saveDraft(task, task.note ?? emptyNote)}
        />,
      );
    }
    return wrap(
      task.id + " · " + project.name,
      <TaskDetail
        task={task}
        focused={w.focus === task.id}
        open={(kind) => {
          if (kind === "pause" || kind === "note") openNote(task, kind === "pause");
          else setPanel({ kind, id: task.id });
        }}
        move={(stage) => move(task, stage)}
        resume={() => resume(task)}
        archive={() => archiveTask(task)}
      />,
    );
  }

  return (
    <div
      className="workspace"
      onChangeCapture={() => {
        if (failure) setFailure(undefined);
      }}
    >
      <Navigation page={page} go={go} />
      <main>
        <header className="topbar">
          <DialogTrigger>
            <Button className="switcher" aria-label={"Switch project, " + (project?.name ?? "Agility")}>
              <span>{project?.name ?? "Agility"}</span>
              <CaretDown />
            </Button>
            <Popover placement="bottom start" className="popover">
              <Dialog aria-label="Switch project">
                {({ close }) => (
                  <>
                    <h3>Recent projects</h3>
                    {projects.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          close();
                          visit(p);
                        }}
                      >
                        <span>{p.name}</span>
                        {project?.id === p.id && <Check />}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        close();
                        editProject();
                      }}
                    >
                      <Plus />
                      New project
                    </button>
                  </>
                )}
              </Dialog>
            </Popover>
          </DialogTrigger>
          <span className="page-label">{page}</span>
          {project && (
            <button className="new-task" onClick={add}>
              <PlusSquare />
              New task
            </button>
          )}
        </header>
        {content()}
      </main>
      {panel && modal(panel)}
      {!panel && failureUI}
      <div className="live" role="status" aria-live="polite">
        {message && !panel && (
          <span>
            <Check />
            {message}
          </span>
        )}
      </div>
    </div>
  );
}
