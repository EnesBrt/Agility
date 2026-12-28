import { useState } from "react";
import { Plus, TreeStructure } from "@phosphor-icons/react";
import {
  levelNames,
  type Level,
  type Plan,
  type Project,
  type Task,
  type TaskAction,
} from "../workspace/client";
import { canLink, family, hasPlan, planText, readCriteria } from "../workspace/planning";
import { columnName } from "../workspace/view";

export function PlanFields({
  plan,
  update,
  task,
  project,
  busy,
}: {
  plan: Plan;
  update: (plan: Plan) => void;
  task?: Task;
  project: Project;
  busy: boolean;
}) {
  const [expanded, setExpanded] = useState(() => hasPlan(plan));
  const [text, setText] = useState(() => plan.criteria.map((c) => c.description).join("\n"));
  const parents = project.tasks.filter(
    (item) =>
      item.id !== task?.id &&
      (!item.archived || item.id === task?.plan.parentId) &&
      canLink(plan.level, item.plan.level),
  );
  const children = task ? family(project, task).children : [];
  const subtask = plan.level === "subtask";
  const duplicate = new Set(plan.criteria.map((c) => c.description)).size !== plan.criteria.length;
  return (
    <div className="plan-fields-task">
      <button
        type="button"
        className="text-action"
        aria-controls="task-plan"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <TreeStructure aria-hidden />
        Planning · hierarchy, estimate and criteria
      </button>
      <div
        id="task-plan"
        hidden={!expanded}
        onInvalidCapture={(event) => {
          if (expanded) return;
          event.preventDefault();
          const control = event.target as HTMLInputElement | HTMLSelectElement;
          setExpanded(true);
          requestAnimationFrame(() => {
            control.focus();
            control.reportValidity();
          });
        }}
      >
        <div className="field-row">
          <label>
            Level
            <select
              value={plan.level}
              disabled={busy}
              onChange={(e) => update({ ...plan, level: e.target.value as Level, parentId: null })}
            >
              {(Object.keys(levelNames) as Level[]).map((level) => (
                <option
                  key={level}
                  value={level}
                  disabled={children.some((t) => !canLink(t.plan.level, level))}
                >
                  {levelNames[level]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Estimate (minutes)
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="2147483647"
              step="1"
              disabled={busy}
              value={plan.estimateMinutes ?? ""}
              placeholder="Optional"
              onChange={(e) =>
                update({ ...plan, estimateMinutes: e.target.value ? Number(e.target.value) : null })
              }
            />
          </label>
        </div>
        {children.length > 0 && (
          <p className="hint">Only levels that keep the existing child links are available.</p>
        )}
        {(plan.level === "story" || subtask) && (
          <label>
            {subtask ? "Parent task or story" : "Parent epic (optional)"}
            <select
              required={subtask}
              value={plan.parentId ?? ""}
              onChange={(e) => update({ ...plan, parentId: e.target.value || null })}
              disabled={busy}
            >
              <option value="">{subtask ? "Choose a parent" : "No epic"}</option>
              {parents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {item.title}
                  {item.archived ? " (archived)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {subtask && !parents.length && (
          <p className="hint">Create a task or user story in this project first.</p>
        )}
        <label>
          Acceptance criteria
          <textarea
            rows={3}
            placeholder="One observable outcome per line"
            value={text}
            disabled={busy}
            aria-invalid={duplicate}
            onChange={(e) => {
              setText(e.target.value);
              update({ ...plan, criteria: readCriteria(e.target.value, task?.plan.criteria ?? []) });
            }}
          />
        </label>
        {duplicate && <p role="alert">Use each criterion once.</p>}
        <p className="hint">
          One per line. Editing a criterion resets its result. The project checklist stays separate.
        </p>
      </div>
    </div>
  );
}

export function PlanSummary({ task }: { task: Task }) {
  const text = planText(task);
  return text ? <span className="plan-summary">{text}</span> : null;
}

export function Breakdown({
  project,
  task,
  inspect,
  addChild,
  submit,
  disabled,
}: {
  project: Project;
  task: Task;
  inspect: (task: Task) => void;
  addChild: () => void;
  submit: (action: TaskAction) => void;
  disabled: boolean;
}) {
  const { parent, children, count, complete } = family(project, task);
  const { level, criteria } = task.plan;
  const epic = level === "epic";
  const add = !task.archived && level !== "subtask";
  const archivedCount = children.length - count;
  if (!add && !children.length && !hasPlan(task.plan)) return null;
  return (
    <section className="task-breakdown" aria-label="Planning" inert={disabled}>
      <PlanSummary task={task} />
      {parent && (
        <button className="parent-link" onClick={() => inspect(parent)}>
          <TreeStructure aria-hidden />
          Parent · {parent.code} · {parent.title}
          {parent.archived ? " (archived)" : ""}
        </button>
      )}
      {criteria.length > 0 && (
        <div className="criteria">
          <h4>Acceptance criteria</h4>
          {criteria.map((item, index) => (
            <label key={item.description}>
              <input
                type="checkbox"
                disabled={task.archived || disabled}
                checked={item.met}
                onChange={(e) => submit({ type: "setCriterion", id: task.id, index, met: e.target.checked })}
              />
              <span>{item.description}</span>
            </label>
          ))}
        </div>
      )}
      {children.length > 0 && (
        <>
          <h4>
            {epic ? "User stories" : "Subtasks"} · {complete} of {count} done
            {archivedCount > 0 ? " · " + archivedCount + " archived" : ""}
          </h4>
          <div className="child-items">
            {children.map((child) => (
              <button key={child.id} onClick={() => inspect(child)}>
                <span>
                  {child.code} · {child.title}
                </span>
                <small className={child.stage === "done" && !child.archived ? "done" : ""}>
                  {child.archived ? "Archived" : columnName(project, child)}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      {add && (
        <button className="text-action" onClick={addChild}>
          <Plus aria-hidden />
          {epic ? "Add story" : "Add subtask"}
        </button>
      )}
    </section>
  );
}
