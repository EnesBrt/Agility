import { useMemo, useState } from "react";
import { BookmarkSimple, MagnifyingGlass, Trash } from "@phosphor-icons/react";
import {
  kinds,
  priorities,
  sortNames,
  type Filters,
  type Home,
  type SavedView,
  type Task,
} from "../workspace/client";
import { cleanSearch, searchTasks, uniqueLabels } from "../workspace/search";
import { columnName, label, stageNames } from "../workspace/view";
import { Sheet, type DialogProps } from "./Dialog";
import { BlockMark } from "./Dependencies";
import { blockText } from "../workspace/dependencies";
import { PlanSummary } from "./Planning";
import { planText } from "../workspace/planning";
import { Labels } from "./Labels";
import { StageLabel } from "./Board";

const statuses: Record<Filters["status"], string> = {
  all: "All on board",
  open: "Open tasks",
  planned: "Current sprint or draft",
  ...stageNames,
  archived: "Archived tasks",
};
const batch = 60;

export interface ViewEditor {
  view?: SavedView;
  filters: Filters;
  saved: (view: SavedView) => void;
}

export function SearchPage({
  home,
  inspect,
  edit,
  remove,
  move,
}: {
  home: Home;
  inspect: (task: Task) => void;
  move: (task: Task) => void;
  edit: (editor: ViewEditor) => void;
  remove: (view: SavedView) => void;
}) {
  const [filters, setFilters] = useState(cleanSearch);
  const [selected, setSelected] = useState<string>();
  const [limit, setLimit] = useState(batch);
  const view = home.views.find((v) => v.id === selected);
  const dirty =
    view && (Object.keys(filters) as (keyof Filters)[]).some((key) => view.filters[key] !== filters[key]);
  const results = useMemo(() => searchTasks(home.projects, filters), [home.projects, filters]);
  const labels = useMemo(
    () =>
      uniqueLabels([
        ...(filters.label ? [filters.label] : []),
        ...home.projects.flatMap((p) => p.tasks.flatMap((t) => t.labels)),
      ]).sort((a, b) => a.localeCompare(b)),
    [home.projects, filters.label],
  );
  const archived = home.archivedProjects.find((p) => p.id === filters.projectId);

  function update(part: Partial<Filters>) {
    setFilters({ ...filters, ...part });
    setLimit(batch);
  }
  function choose(item?: SavedView) {
    setSelected(item?.id);
    setFilters(item?.filters ?? cleanSearch);
    setLimit(batch);
  }
  function save(existing?: SavedView) {
    edit({ view: existing, filters: { ...filters, query: filters.query.trim() }, saved: choose });
  }

  return (
    <div className="page finder">
      <div className="page-head">
        <h1>Search tasks</h1>
        <div className="view-actions">
          {home.views.length > 0 && (
            <select
              aria-label="Saved views"
              value={view?.id ?? ""}
              onChange={(event) => choose(home.views.find((v) => v.id === event.target.value))}
            >
              <option value="">Saved views</option>
              {home.views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          {view && (
            <>
              <button className="text-action" onClick={() => save(view)}>
                {dirty ? "Update view" : "Rename view"}
              </button>
              <button
                className="icon"
                title="Delete view"
                aria-label="Delete view"
                onClick={() => remove(view)}
              >
                <Trash aria-hidden />
              </button>
            </>
          )}
          <button className="secondary" onClick={() => save()}>
            <BookmarkSimple aria-hidden />
            {view ? "Save as new" : "Save view"}
          </button>
        </div>
      </div>
      <label className="search">
        <MagnifyingGlass aria-hidden />
        <input
          id="global-search"
          type="search"
          autoFocus
          value={filters.query}
          placeholder="Search by task, project, label or saved note"
          aria-label="Search all tasks"
          aria-keyshortcuts="Meta+K Control+K"
          onChange={(e) => update({ query: e.target.value })}
        />
      </label>
      <div className="search-filters">
        <label>
          Project
          <select
            value={filters.projectId ?? ""}
            onChange={(e) => update({ projectId: e.target.value || null })}
          >
            <option value="">All active projects</option>
            {home.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
            {archived && <option value={archived.id}>{archived.name} (archived)</option>}
          </select>
        </label>
        <label>
          Status
          <select
            value={filters.status}
            onChange={(e) => update({ status: e.target.value as Filters["status"] })}
          >
            {Object.entries(statuses).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Availability
          <select
            value={filters.availability ?? ""}
            onChange={(e) => update({ availability: (e.target.value || null) as Filters["availability"] })}
          >
            <option value="">Any</option>
            <option value="blocked">Blocked</option>
            <option value="available">Available</option>
          </select>
        </label>
        <label>
          Type
          <select
            value={filters.kind ?? ""}
            onChange={(e) => update({ kind: (e.target.value || null) as Filters["kind"] })}
          >
            <option value="">All types</option>
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {label(kind)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select
            value={filters.priority ?? ""}
            onChange={(e) => update({ priority: (e.target.value || null) as Filters["priority"] })}
          >
            <option value="">Any priority</option>
            {priorities.map((priority) => (
              <option key={priority} value={priority}>
                {label(priority)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Label
          <select value={filters.label ?? ""} onChange={(e) => update({ label: e.target.value || null })}>
            <option value="">All labels</option>
            {labels.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select value={filters.sort} onChange={(e) => update({ sort: e.target.value as Filters["sort"] })}>
            {Object.entries(sortNames).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <header className="result-count">
        <span role="status">
          {results.length} {results.length === 1 ? "task" : "tasks"}
          {dirty ? " · Unsaved filters" : ""}
        </span>
        <button className="text-action" onClick={() => choose()}>
          Clear filters
        </button>
      </header>
      {!results.length && (
        <div className="empty">
          <h2>{archived ? "This project is archived" : "No matching tasks"}</h2>
          <p>
            {archived
              ? "Restore the project from Projects or choose a different project."
              : "Try a different search or clear the filters."}
          </p>
        </div>
      )}
      <section aria-label="Search results">
        {results.slice(0, limit).map(({ task, project }) => (
          <button
            key={task.id}
            id={"task-" + task.id}
            className="search-result"
            aria-label={[
              task.code,
              task.title,
              project.name,
              label(task.kind),
              label(task.priority) + " priority",
              task.archived ? "Archived" : columnName(project, task),
              blockText(project, task),
              planText(task),
              ...task.labels,
            ]
              .filter(Boolean)
              .join(", ")}
            onClick={() => inspect(task)}
            aria-keyshortcuts={task.archived ? undefined : "M"}
            onKeyDown={(event) => {
              if (
                !task.archived &&
                event.key.toLowerCase() === "m" &&
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey
              ) {
                event.preventDefault();
                move(task);
              }
            }}
          >
            <span className="task-code">{task.code}</span>
            <span className="search-summary">
              <strong>{task.title}</strong>
              <span>
                {project.name} · {label(task.kind)} · {label(task.priority)} priority
              </span>
              <BlockMark project={project} task={task} />
              <PlanSummary task={task} />
              <Labels labels={task.labels} limit={4} />
            </span>
            {task.archived ? (
              <span>Archived</span>
            ) : (
              <StageLabel stage={task.stage} name={columnName(project, task)} />
            )}
          </button>
        ))}
        {results.length > limit && (
          <button className="secondary" onClick={() => setLimit(limit + batch)}>
            Show {Math.min(batch, results.length - limit)} more
          </button>
        )}
      </section>
    </div>
  );
}

export function ViewDialog({
  view,
  save,
  changed,
  ...dialog
}: DialogProps & {
  view?: SavedView;
  save: (name: string) => void;
  changed: () => void;
}) {
  const [name, setName] = useState(view?.name ?? "");
  const title = view ? "Update view" : "Save view";
  return (
    <Sheet {...dialog} title={title}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save(name.trim());
        }}
      >
        <p className="hint">
          Save this search, its filters and sort order. Results update as your tasks change.
        </p>
        <label>
          View name
          <input
            autoFocus
            required
            value={name}
            disabled={dialog.busy}
            placeholder="Release bugs"
            onChange={(e) => {
              setName(e.target.value);
              changed();
            }}
          />
        </label>
        {dialog.error}
        <footer>
          <button type="button" className="secondary" onClick={dialog.close} disabled={dialog.busy}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim() || dialog.busy}>
            {title}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
