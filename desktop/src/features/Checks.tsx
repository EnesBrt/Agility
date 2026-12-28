import { useLayoutEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, Check, ListChecks, Minus, PencilSimple, Plus } from "@phosphor-icons/react";
import type { Project, Task, TaskAction, TaskCheck } from "../workspace/client";
import { checkProgress } from "../workspace/view";

type Submit = (action: TaskAction, onSaved?: () => void) => void;

export function CheckCount({ task }: { task: Task }) {
  if (!task.checks.length) return null;
  const { total, passed, suffix, text } = checkProgress(task);
  return (
    <span className={"check-count" + (total === passed ? " complete" : "")} title={text} aria-hidden>
      <ListChecks weight="bold" />
      {passed}/{total}
      {suffix}
    </span>
  );
}

function CheckForm({
  task,
  check,
  busy,
  submit,
  close,
  clearError,
}: {
  task: Task;
  check?: TaskCheck;
  busy: boolean;
  submit: Submit;
  close: () => void;
  clearError: () => void;
}) {
  const [text, setText] = useState(check?.label ?? "");
  const [removing, setRemoving] = useState(false);
  const label = text.trim();
  const duplicate = task.checks.some((item) => item.id !== check?.id && item.label === label);
  if (removing && check) {
    return (
      <div className="check-form">
        <p>
          Remove <strong>{check.label}</strong> from this task?
        </p>
        <div>
          <button
            className="subtle"
            autoFocus
            disabled={busy}
            onClick={() => {
              clearError();
              setRemoving(false);
            }}
          >
            Keep check
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => submit({ type: "removeCheck", id: task.id, checkId: check.id }, close)}
          >
            Remove check
          </button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="check-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!label || duplicate || busy) return;
        submit({ type: "saveCheck", id: task.id, checkId: check?.id, label }, close);
      }}
    >
      <input
        autoFocus
        required
        aria-label={check ? "Edit check" : "New check"}
        placeholder="What should you verify?"
        value={text}
        disabled={busy}
        aria-invalid={duplicate}
        aria-describedby={duplicate ? "check-duplicate" : undefined}
        onChange={(event) => {
          clearError();
          setText(event.target.value);
        }}
      />
      {duplicate ? (
        <p role="alert" id="check-duplicate">
          This check is already on the task.
        </p>
      ) : (
        check &&
        check.status !== "pending" &&
        label !== check.label && <p className="hint">Saving a new name will reset this check to pending.</p>
      )}
      <div>
        {check && (
          <button
            type="button"
            className="subtle remove"
            disabled={busy}
            onClick={() => {
              clearError();
              setRemoving(true);
            }}
          >
            Remove…
          </button>
        )}
        <button type="button" className="subtle" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy || !label || duplicate}>
          Save check
        </button>
      </div>
    </form>
  );
}

export function TaskChecks({
  task,
  project,
  editing,
  edit,
  submit,
  busy,
  clearError,
}: {
  task: Task;
  project: Project;
  editing?: TaskCheck | "new";
  edit: (check?: TaskCheck | "new") => void;
  submit: Submit;
  busy: boolean;
  clearError: () => void;
}) {
  const add = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const { total, passed, text } = checkProgress(task);
  const locked = task.archived || task.stage === "done";
  const noSnapshot = !task.checks.some((check) => check.fromProject);
  const showTemplate = !locked && noSnapshot && project.definition.length > 0;

  useLayoutEffect(() => {
    if (busy || editing || !trigger.current) return;
    const target = trigger.current.isConnected ? trigger.current : add.current;
    target?.focus();
    trigger.current = null;
  }, [busy, editing, task]);

  if (!total && locked) return null;
  const setStatus = (check: TaskCheck, status: TaskCheck["status"]) => {
    if (!busy && !locked && !editing) submit({ type: "setCheck", id: task.id, checkId: check.id, status });
  };

  return (
    <section className="task-checks" aria-label="Definition of Done">
      <div inert={!!editing}>
        {total > 0 && (
          <>
            <div className="checks-heading">
              <h4>Definition of Done</h4>
              <span role="status">{text}</span>
            </div>
            <div className="check-track" aria-hidden>
              <div
                className={passed === total ? "complete" : ""}
                style={{ width: (100 * passed) / total + "%" }}
              />
            </div>
            <ul>
              {task.checks.map((check) => {
                const passed = check.status === "passed";
                const skipped = check.status === "skipped";
                return (
                  <li key={check.id} className={"check-row " + check.status}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={passed}
                      aria-disabled={locked || busy}
                      aria-describedby={skipped ? "status-" + check.id : undefined}
                      disabled={locked}
                      onClick={() => setStatus(check, passed ? "pending" : "passed")}
                    >
                      <span className="check-box" aria-hidden>
                        {passed ? <Check weight="bold" /> : skipped ? <Minus weight="bold" /> : null}
                      </span>
                      <span>{check.label}</span>
                    </button>
                    {skipped && <small id={"status-" + check.id}>Skipped</small>}
                    {!locked && !passed && (
                      <button
                        type="button"
                        className={skipped ? "icon" : "subtle"}
                        title={skipped ? "Undo skip" : "Skip this check"}
                        aria-label={(skipped ? "Undo skip for " : "Skip ") + check.label}
                        aria-disabled={busy}
                        onClick={() => setStatus(check, skipped ? "pending" : "skipped")}
                      >
                        {skipped ? <ArrowCounterClockwise /> : "Skip"}
                      </button>
                    )}
                    {!locked && !check.fromProject && (
                      <button
                        type="button"
                        className="icon"
                        title="Edit or remove this check"
                        aria-label={"Edit check " + check.label}
                        aria-disabled={busy}
                        onClick={(event) => {
                          if (busy) return;
                          trigger.current = event.currentTarget;
                          edit(check);
                        }}
                      >
                        <PencilSimple />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {showTemplate && (
          <details className="template-preview">
            <summary>
              {project.definition.length} project {project.definition.length === 1 ? "check" : "checks"}
              {task.checksStarted ? " available" : " on start"}
            </summary>
            <ul>
              {project.definition.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        )}
        {!locked && (
          <div className="check-actions">
            <button
              type="button"
              className="text-action"
              ref={add}
              aria-disabled={busy}
              onClick={(event) => {
                if (busy) return;
                trigger.current = event.currentTarget;
                edit("new");
              }}
            >
              <Plus />
              Add check
            </button>
            {showTemplate && task.checksStarted && (
              <button
                type="button"
                className="text-action"
                aria-disabled={busy}
                onClick={(event) => {
                  if (busy) return;
                  trigger.current = event.currentTarget;
                  submit({ type: "applyDefinition", id: task.id });
                }}
              >
                <ListChecks />
                Use project checks
              </button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <CheckForm
          task={task}
          check={editing === "new" ? undefined : editing}
          busy={busy}
          submit={submit}
          close={() => edit()}
          clearError={clearError}
        />
      )}
    </section>
  );
}
