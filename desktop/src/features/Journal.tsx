import { GitPanel, type GitControls } from "./Git";
import { useMemo, useState } from "react";
import { ArrowSquareOut, MagnifyingGlass, Notebook, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import type { Project } from "../workspace/client";
import {
  filterJournal,
  journalKinds,
  journalRows,
  sourceKinds,
  type Category,
  type Source,
  type JournalEntry,
} from "../workspace/journal";
import { Sheet } from "./Dialog";
import { ToolFooter, type ProjectTools, type ToolDialogProps } from "./ProjectTools";

function EntryDialog({
  project,
  entry,
  reset,
  ...dialog
}: ToolDialogProps & { project: Project; entry?: JournalEntry; reset: () => void }) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [category, setCategory] = useState<Category>(entry?.category ?? "decision");
  const [taskId, setTaskId] = useState(entry?.taskId ?? "");
  return (
    <Sheet {...dialog} title={entry ? "Edit journal entry" : "New journal entry"}>
      <form
        className="journal-form"
        onChange={dialog.changed}
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          dialog.save(
            {
              type: "journal",
              projectId: project.id,
              action: {
                type: "save",
                id: entry?.id,
                entry: { category, title: title.trim(), body, taskId: taskId || null },
              },
            },
            entry ? "Entry updated." : "Entry saved.",
            entry ? undefined : reset,
          );
        }}
      >
        <fieldset disabled={dialog.busy} className="tool-fields">
          <label>
            Entry type
            <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
              {Object.entries(journalKinds).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What should you remember?"
            />
          </label>
          <label>
            Details
            <textarea
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Context, trade-offs or what to try next"
            />
          </label>
          <label>
            Linked task
            <select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">No task</option>
              {project.tasks.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.code} · {t.title}
                  {t.archived ? " (archived)" : ""}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        <ToolFooter label={entry ? "Save changes" : "Save entry"} dialog={dialog} disabled={!title.trim()} />
      </form>
    </Sheet>
  );
}

function RemoveEntry({
  project,
  entry,
  ...dialog
}: ToolDialogProps & { project: Project; entry: JournalEntry }) {
  return (
    <Sheet {...dialog} title="Delete journal entry?">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dialog.save(
            { type: "journal", projectId: project.id, action: { type: "remove", id: entry.id } },
            "Journal entry deleted.",
          );
        }}
      >
        <p>
          Delete <strong>{entry.title}</strong> from this journal? Its linked task will stay in the project.
        </p>
        <ToolFooter dialog={dialog} label="Delete entry" />
      </form>
    </Sheet>
  );
}

export function Journal({ project, inspect, openDialog, choose, link }: ProjectTools & GitControls) {
  const [git, setGit] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Source | "all">("all");
  const [limit, setLimit] = useState(40);
  const rows = useMemo(() => journalRows(project), [project]);
  const results = useMemo(() => filterJournal(rows, query, category), [rows, query, category]);
  function reset() {
    setQuery("");
    setCategory("all");
    setLimit(40);
  }
  function edit(entry?: JournalEntry) {
    openDialog((d) => <EntryDialog {...d} project={project} entry={entry} reset={reset} />);
  }
  return (
    <section className="page product-page journal">
      <div className="page-head">
        <h1 tabIndex={-1}>Journal</h1>
        {!git && (
          <button className="primary" onClick={() => edit()}>
            <Plus />
            New entry
          </button>
        )}
      </div>
      <div className="tabs journal-tabs">
        <button aria-pressed={!git} onClick={() => setGit(false)}>
          Entries
        </button>
        <button aria-pressed={git} onClick={() => setGit(true)}>
          Git
        </button>
      </div>
      {git ? (
        <GitPanel project={project} choose={choose} link={link} />
      ) : (
        <>
          <div className="journal-search">
            <label>
              <MagnifyingGlass aria-hidden />
              <input
                type="search"
                aria-label="Search journal"
                placeholder="Search decisions, notes or task codes"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(40);
                }}
              />
            </label>
            <select
              aria-label="Filter journal"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as Source | "all");
                setLimit(40);
              }}
            >
              <option value="all">All entries</option>
              {Object.entries(sourceKinds).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            {(query || category !== "all") && (
              <button className="text-action" onClick={reset}>
                Clear
              </button>
            )}
          </div>
          <div className="journal-count">
            <small role="status">
              {results.length} {results.length === 1 ? "entry" : "entries"} in {project.name}
            </small>
          </div>
          {results.length === 0 ? (
            <div className="empty tool-empty">
              <Notebook weight="duotone" aria-hidden />
              <h2>{rows.length ? "No matching entries" : "Keep track of what you learn"}</h2>
              <p>
                {rows.length
                  ? "Try fewer words or clear the filters."
                  : "Record a decision, problem, solution or lesson. Confirmed task notes, session notes, sprint reviews and shipped releases appear here automatically."}
              </p>
            </div>
          ) : (
            <ol className="journal-list">
              {results
                .slice(0, limit)
                .map(({ key, at, entry, dayOnly, category: kind, task, title, body }) => (
                  <li key={key}>
                    <div className="journal-stamp">
                      <strong>{sourceKinds[kind]}</strong>
                      <time dateTime={dayOnly ? undefined : new Date(at).toISOString()}>
                        {new Date(at).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                        {!dayOnly && (
                          <span>
                            {new Date(at).toLocaleTimeString(undefined, {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        )}
                      </time>
                      {entry && entry.updatedAt !== entry.createdAt && (
                        <small title={new Date(entry.updatedAt).toLocaleString()}>Edited</small>
                      )}
                    </div>
                    <article>
                      <header className="tool-line">
                        <h2>{title}</h2>
                        {entry && (
                          <div className="journal-actions">
                            <button
                              className="icon"
                              aria-label={"Edit " + entry.title}
                              onClick={() => edit(entry)}
                            >
                              <PencilSimple />
                            </button>
                            <button
                              className="icon"
                              aria-label={"Delete " + entry.title}
                              onClick={() =>
                                openDialog((d) => <RemoveEntry {...d} project={project} entry={entry} />)
                              }
                            >
                              <Trash />
                            </button>
                          </div>
                        )}
                      </header>
                      {body && <p className="preserve-lines">{body}</p>}
                      {task && (
                        <button className="text-action" onClick={() => inspect(task)}>
                          <ArrowSquareOut />
                          {task.code}
                          {kind !== "resume" && " · " + task.title}
                          {task.archived && " (archived)"}
                        </button>
                      )}
                    </article>
                  </li>
                ))}
            </ol>
          )}
          {limit < results.length && (
            <button className="secondary" onClick={() => setLimit(limit + 40)}>
              Show more entries
            </button>
          )}
        </>
      )}
    </section>
  );
}
