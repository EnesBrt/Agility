import { useState, type ReactNode } from "react";
import {
  Archive,
  ArrowCounterClockwise,
  ArrowRight,
  Check,
  Database,
  Desktop,
  FolderSimplePlus,
  Moon,
  Pause,
  PencilSimple,
  Play,
  Plus,
  Sun,
} from "@phosphor-icons/react";
import { age, openCount, suggestion, type Task, type Project, type Workspace } from "./workspace";
import { StageLabel } from "./Board";
import { NoteLines } from "./Dialogs";

export function Home({
  task,
  focused,
  resume,
  edit,
  pause,
  inspect,
  openBoard,
  children,
  discard,
}: {
  task?: Task;
  focused: boolean;
  resume: () => void;
  edit: () => void;
  pause: () => void;
  inspect: () => void;
  openBoard: () => void;
  children: ReactNode;
  discard: () => void;
}) {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          {task ? (
            <>
              <div className="context">
                <StageLabel stage={task.stage} />
                <span>
                  {focused
                    ? "In focus"
                    : task.paused
                      ? "Paused " + age(task.paused)
                      : task.note
                        ? "Saved " + age(task.note.saved)
                        : "Ready to resume"}
                </span>
              </div>
              <h1>{task.title}</h1>
              {task.note ? (
                <NoteLines note={task.note} />
              ) : (
                <p className="missing">No note saved yet. Add a next step to make coming back easier.</p>
              )}
              {task.draft && (
                <div className="draft-info">
                  <span>Recovered draft</span>
                  <button className="text-action" onClick={edit}>
                    Continue draft
                  </button>
                  <button className="subtle" onClick={discard}>
                    Discard
                  </button>
                </div>
              )}
              <div className="hero-actions">
                {focused ? (
                  <button className="primary" onClick={pause}>
                    <Pause weight="fill" />
                    Pause task
                  </button>
                ) : (
                  <button className="primary" onClick={resume}>
                    <Play weight="fill" />
                    Resume task
                  </button>
                )}
                <button className="plain" onClick={task.draft ? inspect : edit}>
                  {task.draft ? <ArrowRight /> : <PencilSimple />}
                  {task.draft ? "Open task" : task.note ? "Edit note" : "Add note"}
                </button>
              </div>
            </>
          ) : (
            <>
              <h1>What’s next?</h1>
              <p className="missing">
                Choose a task to start. Your next action will appear here when you take a break.
              </p>
              <div className="hero-actions">
                <button className="primary" onClick={openBoard}>
                  Choose a task
                  <ArrowRight />
                </button>
              </div>
            </>
          )}
        </div>
        <img className="bird" src="/sapphire-bird.png" alt="" draggable={false} />
      </section>
      <div className="board-title">
        <h2>Project board</h2>
        <button onClick={openBoard}>
          Open board
          <ArrowRight />
        </button>
      </div>
      {children}
    </>
  );
}

export function Welcome({ create, restore }: { create: () => void; restore: () => void }) {
  return (
    <section className="welcome">
      <img src="/sapphire-bird.png" alt="" />
      <h1>Start your first project</h1>
      <p>Capture an idea, start a task and leave yourself a next step.</p>
      <div className="row-actions">
        <button className="primary" onClick={create}>
          <FolderSimplePlus />
          Create project
        </button>
        <button className="secondary" onClick={restore}>
          Restore backup
        </button>
      </div>
    </section>
  );
}

export function Projects({
  workspace,
  visit,
  edit,
  archive,
}: {
  workspace: Workspace;
  visit: (p: Project) => void;
  edit: (p?: Project) => void;
  archive: (p: Project) => void;
}) {
  const [archived, setArchived] = useState(false);
  const viewed = workspace.projects.filter((p) => !!p.archived === archived);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Projects</h1>
        <button className="primary" onClick={() => edit()}>
          <Plus />
          New project
        </button>
      </div>
      <div className="tabs">
        <button aria-pressed={!archived} onClick={() => setArchived(false)}>
          Active
        </button>
        <button aria-pressed={archived} onClick={() => setArchived(true)}>
          Archived
        </button>
      </div>
      {viewed.map((p) => {
        const last = suggestion([p])?.task;
        const count = openCount(p);
        return (
          <article className="project-row" key={p.id}>
            <div>
              <div className="project-name">
                <h2>{p.name}</h2>
                <span>
                  {count} open {count === 1 ? "task" : "tasks"}
                </span>
              </div>
              {p.goal && <p>{p.goal}</p>}
              {last && (
                <small>
                  {last.id === workspace.focus ? "In focus" : "Last task"} · {last.title}
                </small>
              )}
            </div>
            <div className="row-actions">
              {archived ? (
                <button className="secondary" onClick={() => archive(p)}>
                  <ArrowCounterClockwise />
                  Restore
                </button>
              ) : (
                <>
                  <button
                    className="icon"
                    aria-label={"Edit " + p.name}
                    title="Edit project"
                    onClick={() => edit(p)}
                  >
                    <PencilSimple />
                  </button>
                  <button
                    className="icon"
                    aria-label={"Archive " + p.name}
                    title="Archive project"
                    onClick={() => archive(p)}
                  >
                    <Archive />
                  </button>
                  <button className="secondary" aria-label={"Open " + p.name} onClick={() => visit(p)}>
                    Open
                    <ArrowRight />
                  </button>
                </>
              )}
            </div>
          </article>
        );
      })}
      {!viewed.length && (
        <div className="empty">
          <h2>{archived ? "No archived projects" : "No active projects"}</h2>
          {!archived && (
            <button className="secondary" onClick={() => edit()}>
              Create project
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export type Theme = "System" | "Light" | "Dark";
export type Snapshot = { workspace: Workspace; time: number; title: string };
export function Settings({
  theme,
  choose,
  snapshots,
  backup,
  restore,
  loadDemo,
  startEmpty,
  failNext,
  setFailNext,
  drafts,
  review,
}: {
  theme: Theme;
  choose: (theme: Theme) => void;
  snapshots: Snapshot[];
  backup: () => void;
  restore: () => void;
  loadDemo: () => void;
  startEmpty: () => void;
  failNext: boolean;
  setFailNext: (on: boolean) => void;
  drafts: Task[];
  review: (task: Task) => void;
}) {
  const themes = { System: Desktop, Light: Sun, Dark: Moon };
  return (
    <div className="page settings">
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <section>
        <h2>Appearance</h2>
        <p>Follow your device or choose a theme for this preview.</p>
        <div className="choice">
          {(Object.keys(themes) as Theme[]).map((t) => {
            const Icon = themes[t];
            return (
              <button key={t} aria-pressed={t === theme} onClick={() => choose(t)}>
                <Icon />
                {t}
                {theme === t && <Check />}
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h2>Backup & restore</h2>
        <p>
          Try restoring a workspace copy in this tab. Backups include archived tasks and notes. Your
          theme stays the same.
        </p>
        {drafts.length > 0 && (
          <p className="info">
            Review your unsaved notes first.{" "}
            {drafts.map((t) => (
              <button className="text-action" key={t.id} onClick={() => review(t)}>
                Review {t.id}
              </button>
            ))}
          </p>
        )}
        <div className="row-actions">
          <button className="primary" disabled={!!drafts.length} onClick={backup}>
            <Database />
            Create backup
          </button>
          <button
            className="secondary"
            disabled={!snapshots.length || !!drafts.length}
            onClick={restore}
          >
            <ArrowCounterClockwise />
            Restore backup
          </button>
        </div>
        {snapshots.length > 0 && (
          <small>
            {snapshots[0].title} · {age(snapshots[0].time)}
          </small>
        )}
      </section>
      <section>
        <h2>Preview data</h2>
        <p>
          These examples live in this tab. Refreshing resets the preview, including notes and backup
          copies. No files are written to disk.
        </p>
        <div className="row-actions">
          <button className="secondary" onClick={loadDemo}>
            Load sample projects
          </button>
          <button className="secondary" onClick={startEmpty}>
            Start empty
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={failNext} onChange={(e) => setFailNext(e.target.checked)} />
          Simulate an error on the next save
        </label>
      </section>
    </div>
  );
}

export function Restore({
  snapshots,
  restore,
  cancel,
}: {
  snapshots: Snapshot[];
  restore: (s: Snapshot) => void;
  cancel: () => void;
}) {
  const [selected, setSelected] = useState(0);
  const snapshot = snapshots[selected];
  return (
    <>
      <label>
        Workspace copy
        <select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
          {snapshots.map((s, i) => (
            <option value={i} key={i}>
              {s.title} · {new Date(s.time).toLocaleString()}
            </option>
          ))}
        </select>
      </label>
      <p>
        {snapshot.workspace.projects.length} projects ·{" "}
        {snapshot.workspace.projects.reduce((n, p) => n + p.tasks.length, 0)} tasks
      </p>
      <p>
        This will replace all projects and tasks in this tab. You can recover the current workspace from
        the list of copies.
      </p>
      <footer>
        <button className="secondary" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" onClick={() => restore(snapshot)}>
          Replace workspace
        </button>
      </footer>
    </>
  );
}
