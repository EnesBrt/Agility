import { useState } from "react";
import { ArrowRight, CheckCircle, Circle, MapTrifold, PencilSimple, Plus } from "@phosphor-icons/react";
import type { ProjectTools } from "./ProjectTools";
import { ReleaseDialog, Shipped } from "./Release";
import { MoveVersionTask, RemoveVersion, VersionDialog } from "./VersionDialog";
import { formatDay, sprintCoverage, versionRows, type ProductVersion } from "../workspace/roadmap";
import { columnName, label } from "../workspace/view";

export function Roadmap({ project, inspect, openDialog }: ProjectTools) {
  const [active, select] = useState("");
  const version = project.versions.find((v) => v.id === active) ?? project.versions[0];
  const edit = (value?: ProductVersion) =>
    openDialog((dialog) => <VersionDialog {...dialog} version={value} project={project} selected={select} />);
  const rows = version ? versionRows(project, version) : [];
  const coverage = version ? sprintCoverage(project, version) : [];
  const completed = new Set(project.tasks.filter((t) => t.stage === "done").map((t) => t.id));
  const required = rows.filter((r) => r.required);
  const done = required.filter((r) => completed.has(r.task.id)).length;
  return (
    <section className="page product-page">
      <div className="page-head">
        <h1 tabIndex={-1}>Roadmap</h1>
        <button className="primary" onClick={() => edit()}>
          <Plus />
          New version
        </button>
      </div>
      {!version ? (
        <div className="empty tool-empty">
          <MapTrifold aria-hidden weight="duotone" />
          <h2>Plan your first release</h2>
          <p>
            Group goals, milestones and tasks into a version. As you plan sprints, you’ll see which ones
            contribute to the release.
          </p>
        </div>
      ) : (
        <div className="version-layout">
          <nav aria-label="Product versions" className="version-list">
            {project.versions.map((v) => (
              <button
                key={v.id}
                aria-current={v === version ? "true" : undefined}
                onClick={() => select(v.id)}
              >
                <strong>{v.name}</strong>
                <small>
                  {v.release.shipment && v.release.review
                    ? "Shipped · " + formatDay(v.release.review.date)
                    : v.target
                      ? formatDay(v.target)
                      : "No target date"}
                </small>
                {!!v.release.review && !v.release.shipment && <small>Review draft</small>}
                {!!v.scope.length && (
                  <small>
                    {v.scope.filter((s) => completed.has(s.taskId)).length} of {v.scope.length} done
                  </small>
                )}
              </button>
            ))}
          </nav>
          {version.release.shipment ? (
            <Shipped key={version.id} version={version} />
          ) : (
            <article className="version-detail">
              <header className="tool-line">
                <div>
                  <small>
                    {version.target ? "Target · " + formatDay(version.target) : "Planned version"}
                  </small>
                  <h2>{version.name}</h2>
                </div>
                <div className="row-actions">
                  <button className="secondary" onClick={() => edit(version)}>
                    <PencilSimple />
                    Edit version
                  </button>
                  <button
                    className="primary"
                    onClick={() =>
                      openDialog((d) => <ReleaseDialog {...d} version={version} project={project} />)
                    }
                  >
                    Review release
                  </button>
                </div>
              </header>
              {!!version.goals.length && (
                <ul className="version-goals">
                  {version.goals.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              )}
              {!!required.length && (
                <div className="scope-meter">
                  <progress max={required.length} value={done} aria-label="Required tasks done" />
                  <small>
                    {done} of {required.length} required done
                  </small>
                </div>
              )}
              {!!version.milestones.length && (
                <section>
                  <h3>Milestones</h3>
                  <ul className="milestone-list">
                    {version.milestones.map((m) => (
                      <li key={m.name}>
                        {m.done ? (
                          <CheckCircle weight="fill" aria-label="Complete" />
                        ) : (
                          <Circle aria-label="Open" />
                        )}
                        {m.name}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h3>Sprint coverage</h3>
                {!coverage.length ? (
                  <p className="tool-muted">Add a version task to a sprint to see it here.</p>
                ) : (
                  <ol className="coverage">
                    {coverage.map(({ sprint: s, count }) => (
                      <li key={s.id}>
                        <strong>
                          Sprint {s.number} ·{" "}
                          {s.endedAt !== null ? "Closed" : s.startedAt !== null ? "Active" : "Draft"}
                        </strong>
                        <span>{s.goal}</span>
                        <small>
                          {count} {count === 1 ? "task" : "tasks"}
                        </small>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
              <section>
                <h3>Version scope · {rows.length}</h3>
                {!rows.length ? (
                  <button className="text-action" onClick={() => edit(version)}>
                    Choose tasks
                  </button>
                ) : (
                  rows.map(({ task, required }) => (
                    <div className="tool-line version-task" key={task.id}>
                      <button className="tool-task" onClick={() => inspect(task)}>
                        <small>
                          {task.code} · {required ? "Required" : "Optional"} · {label(task.priority)} priority
                        </small>
                        <strong>{task.title}</strong>
                        <small>
                          {columnName(project, task)}
                          {task.archived && " · Archived"}
                        </small>
                      </button>
                      <button
                        className="text-action"
                        aria-label={"Move " + task.code + " to another version"}
                        onClick={() =>
                          openDialog((d) => (
                            <MoveVersionTask {...d} project={project} version={version} task={task} />
                          ))
                        }
                      >
                        Move
                        <ArrowRight />
                      </button>
                    </div>
                  ))
                )}
              </section>
              <button
                className="subtle"
                onClick={() =>
                  openDialog((d) => <RemoveVersion {...d} project={project} version={version} />)
                }
              >
                Remove version
              </button>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
