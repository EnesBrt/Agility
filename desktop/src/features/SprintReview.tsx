import { useRef, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import type { Assessment, GoalOutcome, Project, Sprint } from "../workspace/client";
import { hasReview, outcomeLabels, progress, sessionCount, sprintRows } from "../workspace/sprints";
import { columnName } from "../workspace/view";
import { Sheet, type DialogProps } from "./Dialog";
import { SessionLog } from "./WorkSessions";

export function ReviewNotes({ assessment }: { assessment: Assessment }) {
  if (!assessment.result && !assessment.improvement) return null;
  return (
    <dl className="review-notes">
      {assessment.result && (
        <div>
          <dt>Product result</dt>
          <dd>{assessment.result}</dd>
        </div>
      )}
      {assessment.improvement && (
        <div>
          <dt>Next time</dt>
          <dd>{assessment.improvement}</dd>
        </div>
      )}
    </dl>
  );
}

function TaskResults({ rows, project }: { rows: ReturnType<typeof sprintRows>; project: Project }) {
  const essential = progress(rows);
  const optional = rows.filter((row) => row.optional);
  const extraDone = optional.filter((row) => row.stage === "done").length;
  if (!rows.length) return <p>No tasks remain in this sprint.</p>;
  return (
    <details className="review-tasks">
      <summary>
        <CaretDown aria-hidden />
        Task results
        <small>
          {essential.done}/{essential.total} essential done
          {optional.length > 0 && " · " + extraDone + "/" + optional.length + " optional done"}
        </small>
      </summary>
      <ul aria-label="Task results">
        {rows.map(({ task, title, optional }) => (
          <li key={task.id}>
            <small>{task.code}</small>
            <span>
              {title}
              {optional && <small> · Optional</small>}
            </span>
            <small>{columnName(project, task)}</small>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SprintReview({
  project,
  sprint,
  save,
  clearError,
  ...dialog
}: DialogProps & {
  project: Project;
  sprint: Sprint;
  save: (assessment: Assessment, end: boolean) => void;
  clearError: () => void;
}) {
  const [outcome, setOutcome] = useState<GoalOutcome | null>(sprint.assessment?.outcome ?? null);
  const [result, setResult] = useState(sprint.assessment?.result ?? "");
  const [improvement, setImprovement] = useState(sprint.assessment?.improvement ?? "");
  const [missing, setMissing] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  const rows = sprintRows(sprint, new Map(project.tasks.map((task) => [task.id, task])));
  const remaining = rows.filter((row) => row.stage !== "done").length;
  const assessment = { outcome, result: result.trim(), improvement: improvement.trim() };
  const blank = !hasReview(assessment);
  const clearing = blank && sprint.assessment !== null;

  return (
    <Sheet {...dialog} title={"Review sprint " + sprint.number}>
      <form
        className="review-form"
        onSubmit={(event) => {
          event.preventDefault();
          const button = (event.nativeEvent as SubmitEvent).submitter;
          if (!button) return;
          const end = button.getAttribute("value") === "end";
          if (end && !outcome) {
            setMissing(true);
            select.current?.focus();
            return;
          }
          save(assessment, end);
        }}
      >
        <div className="review-context">
          <h3>{sprint.goal}</h3>
          <p className="session-caption">{sessionCount(sprint)}</p>
          <TaskResults rows={rows} project={project} />
          <SessionLog sprint={sprint} />
          <p className="hint">
            Ending the sprint keeps each card in its column with its notes and checks.
            {remaining > 0 &&
              " You can carry " +
                remaining +
                (remaining === 1 ? " unfinished task" : " unfinished tasks") +
                " into your next sprint."}
          </p>
        </div>
        <div className="review-fields">
          <label>
            Goal outcome
            <span className="sprint-select">
              <select
                autoFocus
                ref={select}
                value={outcome ?? ""}
                disabled={dialog.busy}
                aria-invalid={missing}
                aria-describedby={missing ? "outcome-error" : undefined}
                onChange={(event) => {
                  setOutcome((event.target.value || null) as GoalOutcome | null);
                  setMissing(false);
                  clearError();
                }}
              >
                <option value="">Choose an outcome</option>
                {Object.entries(outcomeLabels).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
              <CaretDown aria-hidden />
            </span>
          </label>
          {missing && (
            <p role="alert" id="outcome-error">
              Choose an outcome to end the sprint, or save a draft.
            </p>
          )}
          <div className="review-writing">
            <label>
              <span>
                Product result <small>(optional)</small>
              </span>
              <textarea
                rows={3}
                disabled={dialog.busy}
                value={result}
                placeholder="What works now? What still needs attention?"
                onChange={(event) => {
                  setResult(event.target.value);
                  clearError();
                }}
              />
            </label>
            <label>
              <span>
                Next time <small>(optional)</small>
              </span>
              <textarea
                rows={3}
                disabled={dialog.busy}
                value={improvement}
                placeholder="What would you change about how you worked?"
                onChange={(event) => {
                  setImprovement(event.target.value);
                  clearError();
                }}
              />
            </label>
          </div>
          {clearing && (
            <p className="hint">Clear draft removes the saved review and keeps the sprint open.</p>
          )}
        </div>
        {dialog.error}
        <footer>
          <button type="button" className="subtle" disabled={dialog.busy} onClick={dialog.close}>
            Cancel
          </button>
          <button
            type="submit"
            value="draft"
            className="secondary"
            disabled={dialog.busy || (blank && !clearing)}
          >
            {clearing ? "Clear draft" : "Save draft"}
          </button>
          <button type="submit" value="end" className="primary" disabled={dialog.busy}>
            Save and end sprint
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
