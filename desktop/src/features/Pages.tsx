import {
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
import type { Appearance, Home, Project } from "../workspace/client";

interface ProjectsProps {
  projects: Project[];
  create: () => void;
  edit: (p: Project) => void;
  open: (p: Project) => void;
}

export function Welcome({ create, restore }: { create: () => void; restore: () => void }) {
  return (
    <section className="welcome">
      <img src="/sapphire-bird.png" alt="" draggable={false} />
      <h1>Start your first project</h1>
      <p>Give it a name. You can add a goal now or come back to it later.</p>
      <div className="actions">
        <button className="primary" onClick={create}>
          <FolderSimplePlus />
          Create project
        </button>
        <button className="secondary" onClick={restore}>
          <ArrowCounterClockwise />
          Restore backup
        </button>
      </div>
    </section>
  );
}

function ProjectList({ projects, edit, open }: Omit<ProjectsProps, "create">) {
  return (
    <ul className="project-list">
      {projects.map((project) => (
        <li key={project.id}>
          <button className="project-link" onClick={() => open(project)} aria-label={`Open ${project.name}`}>
            <span className="project-code">{project.code}</span>
            <span className="project-label">
              <strong>{project.name}</strong>
              {project.goal && <span>{project.goal}</span>}
            </span>
            <ArrowRight />
          </button>
          <button className="icon" onClick={() => edit(project)} aria-label={`Edit ${project.name}`}>
            <PencilSimple />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ProjectHome({
  projects,
  edit,
  open,
  create,
  showAll,
}: ProjectsProps & { showAll: () => void }) {
  const [current, ...others] = projects;
  if (!current) return null;
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">
            <FolderSimple /> Current project <span>{current.code}</span>
          </p>
          <h1>{current.name}</h1>
          <p className="goal">{current.goal || "Add a goal to remind yourself what you want to achieve."}</p>
          <div className="actions">
            <button className="primary" onClick={() => edit(current)}>
              <PencilSimple />
              {current.goal ? "Edit project" : "Add a goal"}
            </button>
            <button onClick={create}>
              <Plus />
              New project
            </button>
          </div>
        </div>
        <img src="/sapphire-bird.png" alt="" draggable={false} />
      </section>
      {others.length > 0 && (
        <section className="recent">
          <header>
            <h2>Recent projects</h2>
            <button onClick={showAll}>
              All projects <ArrowRight />
            </button>
          </header>
          <ProjectList projects={others.slice(0, 4)} edit={edit} open={open} />
        </section>
      )}
    </>
  );
}

export function Projects({ create, ...list }: ProjectsProps) {
  return (
    <section className="page">
      <header className="page-title">
        <h1>Projects</h1>
        <button className="primary" onClick={create}>
          <Plus />
          New project
        </button>
      </header>
      {list.projects.length > 0 ? (
        <ProjectList {...list} />
      ) : (
        <p className="empty-list">Your projects will appear here, most recently opened first.</p>
      )}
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
}: {
  home: Home;
  appearance: (value: Appearance) => void;
  backup: () => void;
  restore: (recovery: boolean) => void;
}) {
  return (
    <section className="page settings">
      <header className="page-title">
        <h1>Settings</h1>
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
      <section>
        <h2>Backup and recovery</h2>
        <p>
          Save a copy of your workspace to move it to another computer. Backups contain project data in plain
          text. Keep them in a private location.
        </p>
        <div className="actions">
          <button className="primary" onClick={backup}>
            <Database />
            Create backup
          </button>
          <button className="secondary" onClick={() => restore(false)}>
            <ArrowCounterClockwise />
            Restore backup
          </button>
        </div>
        {home.hasRecovery && (
          <button className="recover" onClick={() => restore(true)}>
            Recover previous workspace <ArrowRight />
          </button>
        )}
      </section>
    </section>
  );
}
