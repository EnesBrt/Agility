import { TaskGitLinks } from "./Git";
import { useState, type ReactNode } from "react";
import {
  Archive,
  ArrowCounterClockwise,
  ArrowRight,
  ArrowsDownUp,
  Check,
  Lightning,
  LinkSimple,
  NotePencil,
  Pause,
  PencilSimple,
  Play,
} from "@phosphor-icons/react";
import {
  kinds,
  priorities,
  type Details,
  type Plan,
  type Project,
  type Stage,
  type Task,
  type TaskAction,
  type TaskCheck,
} from "../workspace/client";
import { column, columnKey, columnName, defaultName, label, stageNames } from "../workspace/view";
import { sprintRoles } from "../workspace/sprints";
import { Sheet, type DialogProps } from "./Dialog";
import { StageLabel } from "./Board";
import { NoteLines, When } from "./NoteLines";
import { Labels } from "./Labels";
import { isDebtLabel } from "../workspace/insights";
import { uniqueLabels } from "../workspace/search";
import { TaskLinks } from "./Dependencies";
import { Breakdown, PlanFields } from "./Planning";
import { childLevel, emptyPlan, hasPlan } from "../workspace/planning";
import { TaskChecks } from "./Checks";

type Submit = (action: TaskAction, onSaved?: () => void) => void;

export interface Confirmation {
  title: string;
  message: ReactNode;
  items?: string[];
  button: string;
  cancelLabel?: string;
  accept: () => void;
}

export function ConfirmDialog({ confirm, ...dialog }: DialogProps & { confirm: Confirmation }) {
  return (
    <Sheet {...dialog} title={confirm.title}>
      <p>{confirm.message}</p>
      {confirm.items && (
        <ul className="pending-checks">
          {confirm.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {dialog.error}
      <footer>
        <button className="secondary" autoFocus disabled={dialog.busy} onClick={dialog.close}>
          {confirm.cancelLabel ?? "Cancel"}
        </button>
        <button className="primary" disabled={dialog.busy} onClick={confirm.accept}>
          {confirm.button}
        </button>
      </footer>
    </Sheet>
  );
}

export function TaskForm({
  task,
  parent,
  project,
  submit,
  ...dialog
}: DialogProps & {
  task?: Task;
  parent?: Task;
  project: Project;
  submit: Submit;
}) {
  const [plan, setPlan] = useState<Plan>(
    task?.plan ?? (parent ? { ...emptyPlan, level: childLevel(parent), parentId: parent.id } : emptyPlan),
  );
  const [details, setDetails] = useState<Details>({
    title: task?.title ?? "",
    description: task?.description ?? "",
    kind: task?.kind ?? (parent ? "feature" : "idea"),
    priority: task?.priority ?? "normal",
  });
  const [labels, setLabels] = useState(task?.labels.join(", ") ?? "");
  const update = (part: Partial<Details>) => setDetails({ ...details, ...part });
  const [invalid, setInvalid] = useState(false);
  return (
    <Sheet
      {...dialog}
      title={
        task
          ? "Edit task"
          : parent
            ? parent.plan.level === "epic"
              ? "New user story"
              : "New subtask"
            : "New task"
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!details.title.trim()) {
            setInvalid(true);
            event.currentTarget.querySelector("input")?.focus();
            return;
          }
          const names = uniqueLabels(labels.split(","));
          const input = {
            ...details,
            ...(hasPlan(plan) || (task && hasPlan(task.plan)) ? { plan } : {}),
            title: details.title.trim(),
            ...(names.length || task?.labels.length ? { labels: names } : {}),
          };
          submit(
            task
              ? { type: "edit", id: task.id, details: input }
              : { type: "add", projectId: project.id, details: input },
          );
        }}
      >
        <p className="hint">
          {project.name} · {task ? columnName(project, task) : defaultName(project, "backlog")}
        </p>
        <label>
          Title
          <input
            autoFocus
            required
            value={details.title}
            placeholder="What needs doing?"
            aria-invalid={invalid}
            aria-describedby={invalid ? "invalid-task" : undefined}
            disabled={dialog.busy}
            onChange={(event) => {
              setInvalid(false);
              update({ title: event.target.value });
            }}
          />
        </label>
        {invalid && (
          <p role="alert" id="invalid-task">
            Enter a task title.
          </p>
        )}
        <label>
          Description (optional)
          <textarea
            rows={3}
            value={details.description}
            disabled={dialog.busy}
            placeholder="Add context or a way to check the result."
            onChange={(e) => update({ description: e.target.value })}
          />
        </label>
        <div className="field-row">
          <label>
            Type
            <select
              value={details.kind}
              disabled={dialog.busy}
              onChange={(e) => update({ kind: e.target.value as Details["kind"] })}
            >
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
              value={details.priority}
              disabled={dialog.busy}
              onChange={(e) => update({ priority: e.target.value as Details["priority"] })}
            >
              {priorities.map((priority) => (
                <option key={priority} value={priority}>
                  {label(priority)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Labels (optional)
          <input
            value={labels}
            disabled={dialog.busy}
            placeholder="release, desktop, offline"
            aria-describedby="label-tip"
            onChange={(e) => setLabels(e.target.value)}
          />
        </label>
        <p className="hint" id="label-tip">
          Separate labels with commas.
        </p>
        <label className="tool-check">
          <input
            type="checkbox"
            checked={labels.split(",").some(isDebtLabel)}
            disabled={dialog.busy}
            onChange={(e) => {
              const names = uniqueLabels(labels.split(",")).filter((l) => !isDebtLabel(l));
              if (e.target.checked) names.push("debt");
              setLabels(names.join(", "));
            }}
          />
          Technical debt
        </label>
        <PlanFields plan={plan} update={setPlan} task={task} project={project} busy={dialog.busy} />
        {dialog.error}
        <footer>
          <button type="button" disabled={dialog.busy} className="secondary" onClick={dialog.close}>
            Cancel
          </button>
          <button type="submit" disabled={dialog.busy} className="primary">
            {task ? "Save changes" : "Create task"}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

export function MoveForm({
  task,
  project,
  submit,
  ...dialog
}: DialogProps & { task: Task; project: Project; submit: Submit }) {
  const [key, setKey] = useState(columnKey(task));
  const target = project.columns.find((c) => c.id === key)!;
  const [before, setBefore] = useState(() => {
    const group = column(project, columnKey(task));
    return group[group.findIndex((item) => item.id === task.id) + 1]?.id ?? "";
  });
  const others = column(project, key).filter((item) => item.id !== task.id);
  return (
    <Sheet {...dialog} title="Move task">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit({
            type: "move",
            id: task.id,
            stage: target.stage,
            columnId: key === target.stage ? undefined : key,
            before: before || undefined,
          });
        }}
      >
        <p className="hint">
          {task.code} · {task.title}
        </p>
        <label>
          Column
          <select
            autoFocus
            value={key}
            disabled={dialog.busy}
            onChange={(e) => {
              setKey(e.target.value);
              setBefore("");
            }}
          >
            {project.columns.map((col) => (
              <option key={col.id} value={col.id}>
                {col.name}
                {col.name !== stageNames[col.stage] ? " · " + stageNames[col.stage] : ""}
              </option>
            ))}
          </select>
        </label>
        {target.limit !== null && (
          <p className="hint">
            {column(project, key).length} tasks · Limit {target.limit}
          </p>
        )}
        <label>
          Position
          <select value={before} disabled={dialog.busy} onChange={(e) => setBefore(e.target.value)}>
            {others.map((item, index) => (
              <option key={item.id} value={item.id}>
                {index + 1}. Before {item.code} · {item.title}
              </option>
            ))}
            <option value="">
              {others.length + 1}. {others.length ? "At the end" : "First in column"}
            </option>
          </select>
        </label>
        {dialog.error}
        <footer>
          <button type="button" disabled={dialog.busy} className="secondary" onClick={dialog.close}>
            Cancel
          </button>
          <button type="submit" disabled={dialog.busy} className="primary">
            Move task
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

export function TaskDetail({
  task,
  project,
  focused,
  submit,
  open,
  archive,
  note,
  discard,
  clearError,
  capture,
  receipt,
  inspect,
  addChild,
  ...dialog
}: DialogProps & {
  task: Task;
  project: Project;
  focused: boolean;
  submit: Submit;
  open: (view: "edit" | "move" | "links") => void;
  archive: () => void;
  note: (pause?: boolean) => void;
  discard: () => void;
  clearError: () => void;
  capture: () => void;
  receipt: string;
  inspect: (task: Task) => void;
  addChild: () => void;
}) {
  const [editing, setEditing] = useState<TaskCheck | "new">();
  const editCheck = (check?: TaskCheck | "new") => {
    clearError();
    setEditing(check);
  };
  const move = (stage: Stage) => submit({ type: "move", id: task.id, stage });
  const working = task.stage === "in_progress" || task.stage === "testing";
  const testing = task.stage === "testing";
  const role = sprintRoles(project).get(task.id);
  return (
    <Sheet
      {...dialog}
      close={editing ? () => editCheck() : dialog.close}
      title={task.code + " · " + project.name}
    >
      <div className="detail" aria-busy={dialog.busy}>
        <div className="metadata">
          {task.archived ? (
            <strong>Archived</strong>
          ) : (
            <StageLabel stage={task.stage} name={columnName(project, task)} />
          )}
          <span>
            {label(task.kind)} · {label(task.priority)} priority
          </span>
          {focused && <span className="focus-label">In focus</span>}
          {role && <span className="focus-label">{role.label}</span>}
        </div>
        <h3>{task.title}</h3>
        <Labels labels={task.labels} />
        {receipt && (
          <p role="status" className="capture-receipt">
            {receipt}
          </p>
        )}
        {task.description && <p className="description">{task.description}</p>}
        <TaskGitLinks task={task} project={project} />
        <TaskLinks task={task} project={project} inspect={inspect} disabled={dialog.busy || !!editing} />
        <Breakdown
          project={project}
          task={task}
          inspect={inspect}
          addChild={addChild}
          disabled={dialog.busy || !!editing}
          submit={submit}
        />
        <TaskChecks
          task={task}
          project={project}
          busy={dialog.busy}
          editing={editing}
          edit={editCheck}
          submit={submit}
          clearError={clearError}
        />
        {dialog.error}
        <div inert={dialog.busy || !!editing}>
          {(working || task.note || task.draft) && (
            <section className="detail-note">
              <header>
                <h4>Resume note</h4>
                {task.note && (
                  <small>
                    Saved <When time={task.note.at} />
                  </small>
                )}
              </header>
              {task.note ? <NoteLines note={task.note} /> : <p>No next step saved yet.</p>}
              {(!task.archived || task.draft) && (
                <div className="row-actions">
                  <button className="text-action" onClick={() => note()}>
                    <NotePencil />
                    {task.draft ? "Continue draft" : task.note ? "Edit note" : "Add note"}
                  </button>
                  {task.draft && (
                    <button className="subtle" onClick={discard}>
                      Discard draft
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
          {!task.archived && (
            <div className="row-actions">
              <button className="subtle" onClick={() => open("edit")}>
                <PencilSimple />
                Edit task
              </button>
              <button className="subtle" onClick={() => open("move")}>
                <ArrowsDownUp />
                Move
              </button>
              <button className="subtle" onClick={capture} aria-keyshortcuts="Meta+N Control+N">
                <Lightning aria-hidden />
                Quick capture
              </button>
              <button className="subtle" onClick={() => open("links")}>
                <LinkSimple aria-hidden />
                Dependencies and blockers
              </button>
              <button className="subtle" onClick={archive}>
                <Archive />
                Archive
              </button>
            </div>
          )}
          <footer>
            {task.archived ? (
              <button className="primary" onClick={archive}>
                <ArrowCounterClockwise />
                Restore to {defaultName(project, "backlog")}
              </button>
            ) : task.stage === "done" ? (
              <button className="primary" onClick={() => move("in_progress")}>
                <ArrowCounterClockwise />
                Reopen task
              </button>
            ) : (
              <>
                {task.stage === "backlog" && (
                  <button className="secondary" onClick={() => move("ready")}>
                    {defaultName(project, "ready") === "Ready"
                      ? "Mark ready"
                      : "Move to " + defaultName(project, "ready")}
                  </button>
                )}
                {task.stage === "in_progress" && (
                  <button className="secondary" onClick={() => move("testing")}>
                    Move to {defaultName(project, "testing")}
                    <ArrowRight />
                  </button>
                )}
                {testing && (
                  <button className="secondary" onClick={() => move("in_progress")}>
                    Back to work
                  </button>
                )}
                {focused ? (
                  <button className={testing ? "secondary" : "primary"} onClick={() => note(true)}>
                    <Pause weight="fill" />
                    Pause task
                  </button>
                ) : working ? (
                  <button
                    className={testing ? "secondary" : "primary"}
                    onClick={() => submit({ type: "resume", id: task.id })}
                  >
                    <Play weight="fill" />
                    Resume task
                  </button>
                ) : (
                  <button className="primary" onClick={() => move("in_progress")}>
                    <Play weight="fill" />
                    Start task
                  </button>
                )}
                {testing && (
                  <button className="primary" onClick={() => move("done")}>
                    <Check />
                    {defaultName(project, "done") === "Done"
                      ? "Mark done"
                      : "Mark done · " + defaultName(project, "done")}
                  </button>
                )}
              </>
            )}
          </footer>
        </div>
      </div>
    </Sheet>
  );
}
