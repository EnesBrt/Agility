import { useState } from "react";
import { Clock, ArrowRight } from "@phosphor-icons/react";
import { suggestions } from "../workspace/suggestions";
import { Sheet, type DialogProps } from "./Dialog";
import type { ProjectTools } from "./ProjectTools";

export function SuggestTask({ project, inspect, openDialog }: ProjectTools) {
  return (
    <button
      className="text-action suggest-task"
      onClick={() =>
        openDialog((dialog) => <SuggestionDialog {...dialog} project={project} inspect={inspect} />)
      }
    >
      <Clock aria-hidden />
      Suggest a task
    </button>
  );
}

function SuggestionDialog({
  project,
  inspect,
  ...dialog
}: DialogProps & Pick<ProjectTools, "project" | "inspect">) {
  const [duration, setDuration] = useState("30");
  const [index, setIndex] = useState(0);
  const [unestimated, setUnestimated] = useState(false);
  function change(value: string) {
    setDuration(value);
    setIndex(0);
    setUnestimated(false);
  }
  const minutes = Number(duration);
  const valid = Number.isSafeInteger(minutes) && minutes > 0;
  const { fit, unknown, blocked, open } = suggestions(project, minutes);
  const options = unestimated ? unknown : fit;
  const current = options[index];
  return (
    <Sheet {...dialog} title="Suggest a task">
      <div className="suggestion">
        <label>
          Minutes available
          <input
            type="number"
            autoFocus
            min="1"
            step="1"
            value={duration}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <div className="period-controls">
          {[15, 30, 60, 120].map((n) => (
            <button key={n} aria-pressed={n === minutes} onClick={() => change(String(n))}>
              {n} min
            </button>
          ))}
        </div>
        {!valid ? (
          <p role="alert">Enter a whole number of minutes greater than zero.</p>
        ) : (
          <>
            <div aria-live="polite" className="suggested-task">
              {current ? (
                <>
                  <small>
                    {current.task.code} · {index + 1} of {options.length}{" "}
                    {unestimated ? "without estimates" : "that fit"}
                  </small>
                  <h3>{current.task.title}</h3>
                  <p>{current.reasons.join(" ")}</p>
                  {current.task.note?.nextAction && (
                    <p className="preserve-lines">Next · {current.task.note.nextAction}</p>
                  )}
                  <div className="row-actions">
                    <button className="primary" onClick={() => inspect(current.task)}>
                      View task
                      <ArrowRight />
                    </button>
                    {options.length > 1 && (
                      <button className="text-action" onClick={() => setIndex((index + 1) % options.length)}>
                        Another suggestion
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <p>
                  {!open
                    ? "This project has no open tasks."
                    : blocked === open
                      ? "Every open task is blocked. Check the blockers in Insights."
                      : "No unblocked task has an estimate within this time."}
                </p>
              )}
            </div>
            {!!unknown.length && (
              <button
                className="text-action"
                onClick={() => {
                  setUnestimated(!unestimated);
                  setIndex(0);
                }}
              >
                {unestimated ? "Back to estimated tasks" : "Show unestimated tasks (" + unknown.length + ")"}
              </button>
            )}
            <p className="hint">
              {blocked ? blocked + " blocked · " : ""}Suggestions favor recent work, sprint commitments, board
              stage and priority. Viewing a suggestion leaves your focus unchanged.
            </p>
          </>
        )}
      </div>
    </Sheet>
  );
}
