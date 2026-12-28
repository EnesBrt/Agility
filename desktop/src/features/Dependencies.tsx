import { useMemo, useState } from "react";
import { LinkSimple, LockSimple, X } from "@phosphor-icons/react";
import type { Project, Task, TaskAction } from "../workspace/client";
import { Sheet, type DialogProps } from "./Dialog";
import {
  blockText,
  dependents,
  prerequisites,
  wouldCycle,
  becomesAvailable,
} from "../workspace/dependencies";
import { columnName } from "../workspace/view";
import { matchText } from "../workspace/search";

type Entry = { project: Project; task: Task };

export function BlockMark({ project, task }: Entry) {
  const text = blockText(project, task);
  return text ? (
    <span className="block-mark" title={text}>
      <LockSimple aria-hidden weight="bold" />
      <span>{text}</span>
    </span>
  ) : null;
}

export function LinksDialog({
  project,
  task,
  save,
  changed,
  ...dialog
}: DialogProps &
  Entry & {
    save: (action: TaskAction) => void;
    changed: () => void;
  }) {
  const [reason, setReason] = useState(task.links.reason);
  const [unblock, setUnblock] = useState(task.links.unblock);
  const [selected, setSelected] = useState(() => prerequisites(project, task));
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(25);
  const excluded = useMemo(() => wouldCycle(project, task), [project, task]);
  const selectedIds = new Set(selected.map((item) => item.id));
  const matches = matchText(query);
  const choices = project.tasks.filter(
    (item) =>
      item.id !== task.id &&
      !selectedIds.has(item.id) &&
      (!item.archived || task.links.dependsOn.includes(item.id)) &&
      matches(item, project),
  );
  const invalid = !!unblock.trim() && !reason.trim();
  return (
    <Sheet title="Dependencies and blockers" {...dialog}>
      <form
        className="link-editor"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid)
            save({
              type: "setLinks",
              id: task.id,
              links: {
                dependsOn: selected.map((item) => item.id),
                reason: reason.trim(),
                unblock: unblock.trim(),
              },
            });
        }}
      >
        <p className="hint">
          {task.code} · {task.title}
        </p>
        <h3>Depends on</h3>
        {selected.length > 0 && (
          <div className="chosen-links">
            {selected.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={dialog.busy}
                aria-label={"Unlink " + item.code}
                onClick={() => {
                  changed();
                  setSelected(selected.filter((t) => t !== item));
                }}
              >
                {item.code} · {item.title}
                {item.archived ? " (archived)" : ""}
                <X aria-hidden />
              </button>
            ))}
          </div>
        )}
        <label>
          Find a prerequisite
          <input
            type="search"
            placeholder="Task code, title or label"
            value={query}
            disabled={dialog.busy}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(25);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
        </label>
        <div className="link-choices">
          {choices.slice(0, limit).map((item) => (
            <button
              type="button"
              key={item.id}
              disabled={dialog.busy || excluded.has(item.id)}
              onClick={() => {
                changed();
                setSelected([...selected, item]);
                setQuery("");
                setLimit(25);
              }}
            >
              <span>
                {item.code} · {item.title}
              </span>
              <small>
                {excluded.has(item.id)
                  ? "Would create a cycle"
                  : item.archived
                    ? "Archived"
                    : columnName(project, item)}
              </small>
            </button>
          ))}
          {choices.length > limit && (
            <button type="button" disabled={dialog.busy} onClick={() => setLimit(limit + 25)}>
              Show more
            </button>
          )}
          {!choices.length && (
            <p className="hint">{query ? "No matching tasks." : "No other tasks in this project."}</p>
          )}
        </div>
        <p className="hint">
          A prerequisite blocks this task until it reaches Done. Reopening it restores the block.
        </p>
        <h3>Manual blocker</h3>
        <label>
          Reason (optional)
          <input
            value={reason}
            disabled={dialog.busy}
            placeholder="Waiting for access"
            onChange={(e) => {
              setReason(e.target.value);
              changed();
            }}
          />
        </label>
        <label>
          What will unblock it?
          <textarea
            rows={2}
            value={unblock}
            disabled={dialog.busy}
            placeholder="Try the test account after access is granted"
            onChange={(e) => {
              setUnblock(e.target.value);
              changed();
            }}
          />
        </label>
        {invalid && <p role="alert">Add a reason for the blocker or clear both fields.</p>}
        {(reason || unblock) && (
          <button
            type="button"
            className="text-action"
            disabled={dialog.busy}
            onClick={() => {
              setReason("");
              setUnblock("");
              changed();
            }}
          >
            Clear manual blocker
          </button>
        )}
        {dialog.error}
        <footer>
          <button className="secondary" type="button" onClick={dialog.close} disabled={dialog.busy}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={dialog.busy || invalid}>
            Save links
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

export function TaskLinks({
  project,
  task,
  inspect,
  disabled,
}: Entry & { inspect: (task: Task) => void; disabled: boolean }) {
  const needs = prerequisites(project, task);
  const unlocks = dependents(project, task);
  const available = new Set(becomesAvailable(project, task).map((t) => t.id));
  if (!needs.length && !unlocks.length && !task.links.reason) return null;
  const link = (item: Task, info: string) => (
    <button key={item.id} onClick={() => inspect(item)}>
      <span>
        {item.code} · {item.title}
        {item.archived ? " (archived)" : ""}
      </span>
      <small>{info}</small>
    </button>
  );
  return (
    <section className="task-links" aria-label="Linked work" inert={disabled}>
      {task.links.reason && (
        <div className="manual-blocker">
          <h4>
            <LockSimple aria-hidden />
            Manual blocker
          </h4>
          <p>{task.links.reason}</p>
          {task.links.unblock && (
            <p>
              <strong>Next step</strong> · {task.links.unblock}
            </p>
          )}
        </div>
      )}
      {!!needs.length && (
        <>
          <h4>
            <LinkSimple aria-hidden />
            Depends on
          </h4>
          <div className="linked-items">
            {needs.map((item) =>
              link(
                item,
                item.stage === "done"
                  ? "Done"
                  : item.archived
                    ? "Restore or unlink"
                    : columnName(project, item),
              ),
            )}
          </div>
        </>
      )}
      {!!unlocks.length && (
        <>
          <h4>
            <LinkSimple aria-hidden />
            Required by
          </h4>
          <div className="linked-items">
            {unlocks.map((item) =>
              link(
                item,
                item.archived
                  ? "Archived"
                  : item.stage === "done"
                    ? "Done"
                    : available.has(item.id)
                      ? task.stage === "done"
                        ? "Available now"
                        : "Ready after this"
                      : "Other blockers",
              ),
            )}
          </div>
        </>
      )}
    </section>
  );
}
