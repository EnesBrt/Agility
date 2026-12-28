import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import { stages, type BoardColumn, type Project, type TaskAction } from "../workspace/client";
import { defaultColumns, stageNames } from "../workspace/view";
import { columnIssue, counts } from "../workspace/workflow";
import { Sheet, type DialogProps } from "./Dialog";

export function WorkflowDialog({
  project,
  save,
  changed,
  ...dialog
}: DialogProps & {
  project: Project;
  save: (action: TaskAction) => void;
  changed: () => void;
}) {
  const [columns, setColumns] = useState(project.columns);
  const [validation, setValidation] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const [announcement, announce] = useState("");
  const before = counts(project);
  const after = counts(project, columns);
  const issue = columnIssue(columns);
  const removed = project.columns.filter(
    (old) => !columns.some((c) => c.id === old.id) && before.get(old.id),
  );
  function update(next: BoardColumn[], message = "") {
    changed();
    setColumns(next);
    announce(message);
  }
  function revise(id: string, fields: Partial<BoardColumn>) {
    update(columns.map((c) => (c.id === id ? { ...c, ...fields } : c)));
  }
  function focusName(index: number) {
    requestAnimationFrame(() =>
      list.current?.querySelectorAll<HTMLInputElement>(".column-editor input[type=text]")[index]?.focus(),
    );
  }
  function shift(index: number, delta: number) {
    const next = columns.slice();
    const item = columns[index]!;
    next.splice(index, 1);
    next.splice(index + delta, 0, item);
    update(next, item.name + " moved to position " + (index + delta + 1) + ".");
    focusName(index + delta);
  }
  function add() {
    const index = columns.findIndex((c) => c.id === "done");
    const next = columns.slice();
    next.splice(index, 0, { id: crypto.randomUUID(), stage: "in_progress", name: "", limit: null });
    update(next, "Added column at position " + (index + 1) + ".");
    focusName(index);
  }
  return (
    <Sheet {...dialog} title="Customize board">
      <form
        className="workflow-form"
        onSubmit={(e) => {
          e.preventDefault();
          setValidation(true);
          if (issue) return;
          save({
            type: "configureBoard",
            projectId: project.id,
            columns: columns.map((c) => ({ ...c, name: c.name.trim() })),
          });
        }}
      >
        <p className="hint">
          Changes apply only to <strong>{project.name}</strong>. Each column keeps its stage after saving. The
          Done stage completes work. Leave a limit blank for unlimited tasks.
        </p>
        <div className="columns-toolbar">
          <button type="button" className="text-action" onClick={add} disabled={dialog.busy}>
            <Plus aria-hidden />
            Add column
          </button>
          <button
            type="button"
            className="subtle"
            disabled={dialog.busy}
            onClick={() => update(defaultColumns(), "Original layout selected. Save to apply.")}
          >
            Reset to defaults
          </button>
        </div>
        <div className="column-head" aria-hidden>
          <span>Column name</span>
          <span>Stage</span>
          <span>WIP limit</span>
          <span>Order</span>
        </div>
        <ol ref={list} className="column-settings" aria-label="Board columns">
          {columns.map((c, i) => {
            const extra = c.id !== c.stage;
            const original = project.columns.find((item) => item.id === c.id);
            const name = c.name.trim() || "column " + (i + 1);
            const n = after.get(c.id) ?? 0;
            return (
              <li key={c.id} className="column-editor">
                <input
                  type="text"
                  aria-label={"Column " + (i + 1) + " name"}
                  required
                  placeholder="Column name"
                  value={c.name}
                  disabled={dialog.busy}
                  onChange={(e) => revise(c.id, { name: e.target.value })}
                />
                {original || !extra ? (
                  <span className="column-role">{stageNames[c.stage]}</span>
                ) : (
                  <select
                    aria-label={"Stage for " + name}
                    value={c.stage}
                    disabled={dialog.busy}
                    onChange={(e) => revise(c.id, { stage: e.target.value as BoardColumn["stage"] })}
                  >
                    {stages.map((stage) => (
                      <option value={stage} key={stage}>
                        {stageNames[stage]}
                      </option>
                    ))}
                  </select>
                )}
                <div className="limit-cell">
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="2147483647"
                    step="1"
                    disabled={dialog.busy}
                    aria-label={"Limit for " + name}
                    aria-describedby={"load-" + c.id}
                    placeholder="—"
                    value={c.limit ?? ""}
                    onChange={(e) => revise(c.id, { limit: e.target.value ? Number(e.target.value) : null })}
                  />
                  <small id={"load-" + c.id} className={c.limit !== null && n > c.limit ? "over" : ""}>
                    {n} {n === 1 ? "task" : "tasks"}
                  </small>
                </div>
                <div className="column-tools">
                  <button
                    type="button"
                    className="icon"
                    title="Move left"
                    aria-label={"Move " + name + " left"}
                    disabled={dialog.busy || i === 0}
                    onClick={() => shift(i, -1)}
                  >
                    <ArrowUp aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    title="Move right"
                    aria-label={"Move " + name + " right"}
                    disabled={dialog.busy || i === columns.length - 1}
                    onClick={() => shift(i, 1)}
                  >
                    <ArrowDown aria-hidden />
                  </button>
                  {extra && (
                    <button
                      type="button"
                      className="icon"
                      title="Remove column"
                      aria-label={"Remove " + name}
                      disabled={dialog.busy}
                      onClick={() => {
                        update(
                          columns.filter((item) => item.id !== c.id),
                          name + " removed from the layout. Save to apply.",
                        );
                        focusName(Math.min(i, columns.length - 2));
                      }}
                    >
                      <Trash aria-hidden />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="board-announcement" role="status">
          {announcement}
        </div>
        {removed.length > 0 && (
          <div className="relocation">
            {removed.map((old) => {
              const n = before.get(old.id)!;
              return (
                <p key={old.id}>
                  {n} {n === 1 ? "task" : "tasks"} from <strong>{old.name}</strong> will move to the end of{" "}
                  <strong>{columns.find((c) => c.id === old.stage)?.name || stageNames[old.stage]}</strong>.
                </p>
              );
            })}
          </div>
        )}
        {issue && validation && <p role="alert">{issue}</p>}
        {dialog.error}
        <footer>
          <button type="button" className="secondary" disabled={dialog.busy} onClick={dialog.close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={dialog.busy}>
            Save board
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
