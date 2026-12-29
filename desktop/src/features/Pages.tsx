import { SuggestTask } from "./Suggestions";
import type { ToolDialog } from "./ProjectTools";
import { RecentGit } from "./Git";
import { useState, type ReactNode } from "react";
import { checkProgress, countLabel } from "../workspace/view";
import { columnName } from "../workspace/view";
import { StageLabel } from "./Board";
import { BlockMark } from "./Dependencies";
import { NoteLines, When } from "./NoteLines";
import {
  Archive,
  Pause,
  Play,
  ArrowCounterClockwise,
  ArrowRight,
  Check,
  Database,
  Desktop,
  FolderSimple,
  FolderSimplePlus,
  Moon,
  PencilSimple,
  Plus,
  Sun,
} from "@phosphor-icons/react";
import type { Appearance, Home, Project, Task } from "../workspace/client";

interface ProjectsProps {
  home: Home;
  archive: (project: Project, archived: boolean) => void;
  create: () => void;
  edit: (p: Project) => void;
  open: (p: Project) => void;
}

export function Welcome({
  create,
  restore,
  archived,
}: {
  create: () => void;
  restore: () => void;
  archived?: () => void;
}) {
  return (
    <section className="welcome">
      <img src="/sapphire-bird.png" alt="" draggable={false} />
      <h1 tabIndex={-1}>{archived ? "No active projects" : "Start your first project"}</h1>
      <p>
        {archived
          ? "Start something new or bring back an archived project."
          : "Give it a name. You can add a goal now or come back to it later."}
      </p>
      <div className="actions">
        <button className="primary" onClick={create}>
          <FolderSimplePlus />
          Create project
        </button>
        {archived && (
          <button className="secondary" onClick={archived}>
            Archived projects
          </button>
        )}
        <button className="secondary" onClick={restore}>
          <ArrowCounterClockwise />
          Restore backup
        </button>
      </div>
    </section>
  );
}

function ProjectList({
  home,
  open,
  edit,
  archive,
  archived = false,
  recent = false,
}: ProjectsProps & { archived?: boolean; recent?: boolean }) {
  const projects = archived ? home.archivedProjects : recent ? home.projects.slice(0, 4) : home.projects;
  if (!projects.length)
    return (
      <p className="empty-list">
        {archived ? "No archived projects." : "Your projects will appear here, most recently opened first."}
      </p>
    );
  return (
    <ul className="project-list">
      {projects.map((project) => {
        const task = project.tasks.find((item) => item.id === project.resumeId);
        const text = (
          <>
            <span className="project-code">{project.code}</span>{" "}
            <span className="project-label">
              <strong>{project.name}</strong> {project.goal && <span>{project.goal}</span>}{" "}
              {task && (
                <span>
                  {home.focusId === task.id ? "In focus" : "Last task"} · {task.code} · {task.title}
                </span>
              )}
            </span>{" "}
            <small>{countLabel(project.openCount)}</small>
          </>
        );
        return (
          <li key={project.id}>
            {archived ? (
              <>
                <div className="project-link">{text}</div>
                <button
                  className="secondary"
                  onClick={() => archive(project, false)}
                  aria-label={"Restore " + project.name}
                >
                  <ArrowCounterClockwise />
                  Restore
                </button>
              </>
            ) : (
              <>
                <button className="project-link" onClick={() => open(project)}>
                  <span className="sr-only">Open</span> {text}
                  <ArrowRight />
                </button>
                {!recent && (
                  <>
                    <button
                      className="icon"
                      onClick={() => edit(project)}
                      title="Edit project"
                      aria-label={"Edit " + project.name}
                    >
                      <PencilSimple />
                    </button>
                    <button
                      className="icon"
                      onClick={() => archive(project, true)}
                      title="Archive project"
                      aria-label={"Archive " + project.name}
                    >
                      <Archive />
                    </button>
                  </>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ProjectHome({
  current,
  task,
  add,
  openBoard,
  openDialog,
  openBacklog,
  sprint,
  showAll,
  inspect,
  resume,
  note,
  discard,
  children,
  ...list
}: ProjectsProps & {
  current: Project;
  task?: Task;
  add: () => void;
  openBoard: () => void;
  openDialog: (render: ToolDialog) => void;
  openBacklog: () => void;
  sprint: ReactNode;
  showAll: () => void;
  inspect: (task: Task) => void;
  resume: (task: Task) => void;
  note: (task: Task, pause?: boolean) => void;
  discard: (task: Task) => void;
  children: ReactNode;
}) {
  const focused = task?.id === list.home.focusId;
  const savedOnPause = task?.note && task.pausedAt === task.note.at;
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          {task ? (
            <>
              <div className="context">
                <StageLabel stage={task.stage} name={columnName(current, task)} />
                <button
                  className="hero-code"
                  aria-label={"Open task " + task.code}
                  onClick={() => inspect(task)}
                >
                  {task.code}
                </button>
                <span>
                  {focused ? (
                    "In focus"
                  ) : task.pausedAt ? (
                    <>
                      {savedOnPause ? "Paused and saved" : "Paused"} <When time={task.pausedAt} />
                    </>
                  ) : task.lastActiveAt ? (
                    <>
                      Last active <When time={task.lastActiveAt} />
                    </>
                  ) : (
                    "Ready to resume"
                  )}
                </span>
                {task.note && !savedOnPause && (
                  <span>
                    Saved <When time={task.note.at} />
                  </span>
                )}
                {task.checks.length > 0 && (
                  <button className="text-action" onClick={() => inspect(task)}>
                    {checkProgress(task).text}
                  </button>
                )}
              </div>
              <h1 tabIndex={-1}>{task.title}</h1>
              <BlockMark task={task} project={current} />
              {task.note ? (
                <NoteLines note={task.note} nextFirst />
              ) : (
                <p className="missing">No note saved yet. Add a next step to make coming back easier.</p>
              )}
              {task.draft && (
                <div className="draft-info">
                  <span>Recovered draft</span>
                  <button className="text-action" onClick={() => note(task)}>
                    Continue draft
                  </button>
                  <button className="subtle" onClick={() => discard(task)}>
                    Discard
                  </button>
                </div>
              )}
              <div className="hero-actions">
                {focused ? (
                  <button className="primary" onClick={() => note(task, true)}>
                    <Pause weight="fill" />
                    Pause task
                  </button>
                ) : (
                  <button className="primary" onClick={() => resume(task)}>
                    <Play weight="fill" />
                    Resume task
                  </button>
                )}
                {task.draft ? (
                  <button onClick={() => inspect(task)}>
                    Open task
                    <ArrowRight />
                  </button>
                ) : (
                  <button onClick={() => note(task)}>
                    <PencilSimple />
                    {task.note ? "Edit note" : "Add note"}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="eyebrow">
                <FolderSimple />
                Current project <span>{countLabel(current.openCount)}</span>
              </p>
              <h1 tabIndex={-1}>{current.name}</h1>
              <p className="goal">
                {current.goal || "Add a goal to remind yourself what you want to achieve."}
              </p>
              <div className="hero-actions">
                {current.openCount ? (
                  <button className="primary" onClick={openBacklog}>
                    Choose a task <ArrowRight />
                  </button>
                ) : (
                  <button className="primary" onClick={add}>
                    <Plus />
                    Create task
                  </button>
                )}
                <button onClick={() => list.edit(current)}>
                  <PencilSimple />
                  {current.goal ? "Edit project" : "Add a goal"}
                </button>
              </div>
            </>
          )}
        </div>
        <img className="bird" src="/sapphire-bird.png" alt="" draggable={false} />
      </section>
      {current.git.connected && <RecentGit project={current} task={task} />}
      {sprint}
      <header className="board-title">
        <h2>Project board</h2>
        <div className="row-actions">
          <SuggestTask project={current} inspect={inspect} openDialog={openDialog} />
          <button onClick={openBoard}>
            Open board <ArrowRight />
          </button>
        </div>
      </header>
      {children}
      {list.home.projects.length > 1 && (
        <section className="recent">
          <header>
            <h2>Recent projects</h2>
            <button onClick={showAll}>
              All projects <ArrowRight />
            </button>
          </header>
          <ProjectList {...list} recent />
        </section>
      )}
    </>
  );
}

export function Projects(props: ProjectsProps) {
  const [archived, setArchived] = useState(
    () => !props.home.projects.length && !!props.home.archivedProjects.length,
  );
  return (
    <section className="page">
      <header className="page-title">
        <h1 tabIndex={-1}>Projects</h1>
        <button className="primary" onClick={props.create}>
          <Plus />
          New project
        </button>
      </header>
      <div className="tabs">
        <button aria-pressed={!archived} onClick={() => setArchived(false)}>
          Active
        </button>
        <button aria-pressed={archived} onClick={() => setArchived(true)}>
          Archived
        </button>
      </div>
      <ProjectList {...props} archived={archived} />
    </section>
  );
}

const themes = [
  ["system", "System", Desktop],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;

export function Settings({
  home,
  appearance,
  backup,
  restore,
  recover,
  review,
  discard,
}: {
  review: (task: Task) => void;
  discard: (task: Task) => void;
  home: Home;
  appearance: (value: Appearance) => void;
  backup: () => void;
  restore: () => void;
  recover: () => void;
}) {
  const drafts = [...home.projects, ...home.archivedProjects].flatMap((project) =>
    project.tasks.filter((task) => task.draft).map((task) => ({ project, task })),
  );
  return (
    <section className="page settings">
      <header className="page-title">
        <h1 tabIndex={-1}>Settings</h1>
      </header>
      <section>
        <h2>Appearance</h2>
        <p>Choose a theme for this device. System follows your computer’s settings.</p>
        <div className="actions" role="group" aria-label="Appearance">
          {themes.map(([value, label, Icon]) => (
            <button
              key={value}
              className="secondary"
              aria-pressed={home.appearance === value}
              onClick={() => appearance(value)}
            >
              <Icon />
              {label}
              {home.appearance === value && <Check weight="bold" />}
            </button>
          ))}
        </div>
      </section>
      {drafts.length > 0 && (
        <section>
          <h2>Unfinished notes</h2>
          <p>Save or discard these drafts before creating or restoring a backup.</p>
          {drafts.map(({ project, task }) => (
            <div className="draft-row" key={task.id}>
              <div>
                <strong>
                  {task.code} · {task.title}
                </strong>
                <br />
                <small>
                  {project.name}
                  {(task.archived || home.archivedProjects.includes(project)) && " · Archived"}
                </small>
              </div>
              <button className="text-action" onClick={() => review(task)}>
                Continue draft
              </button>
              <button className="subtle" onClick={() => discard(task)}>
                Discard
              </button>
            </div>
          ))}
        </section>
      )}
      <section>
        <h2>Backup and recovery</h2>
        <p>
          Backups include your projects, archived work, notes, sessions, reviews, releases, journal,
          retrospectives and Git links. Local repository folders stay on this device. Backups are unencrypted.
          Keep them in a private location.
        </p>
        <div className="actions">
          <button className="primary" disabled={!!drafts.length} onClick={backup}>
            <Database />
            Create backup
          </button>
          <button className="secondary" disabled={!!drafts.length} onClick={restore}>
            <ArrowCounterClockwise />
            Restore backup
          </button>
        </div>
        {home.hasRecovery && (
          <button className="recover" disabled={!!drafts.length} onClick={recover}>
            Recover previous workspace <ArrowRight />
          </button>
        )}
      </section>
    </section>
  );
}
