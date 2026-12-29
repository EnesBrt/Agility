import { TaskPages } from "./TaskPages";
import { useRef, useState } from "react";
import { ArrowBendDownRight, CaretDown, MagnifyingGlass } from "@phosphor-icons/react";
import type { Project, Review, SprintAction } from "../workspace/client";
import { carryOver, currentSprint, localDay } from "../workspace/sprints";
import { columnName } from "../workspace/view";
import { Sheet, type DialogProps } from "./Dialog";

export function SprintDialog({
  project,
  save,
  clearError,
  ...dialog
}: DialogProps & {
  project: Project;
  save: (action: SprintAction) => void;
  clearError: () => void;
}) {
  const plan = currentSprint(project);
  const active = plan?.startedAt != null;
  const review = plan?.review;
  const [goal, setGoal] = useState(plan?.goal ?? "");
  const [mode, setMode] = useState<Review["type"]>(review?.type ?? "sessions");
  const [date, setDate] = useState(review?.type === "date" ? review.date : "");
  const [sessions, setSessions] = useState(review?.type === "sessions" ? String(review.count) : "5");
  const [selected, setSelected] = useState(
    () => new Map(plan?.items.map((item) => [item.taskId, item.optional])),
  );
  const [search, setSearch] = useState("");
  const [invalid, setInvalid] = useState<"goal" | "scope">();
  const goalInput = useRef<HTMLInputElement>(null);
  const scope = useRef<HTMLDivElement>(null);
  const essential = Array.from(selected.values()).filter((optional) => !optional).length;
  const available = project.tasks.filter(
    (task) => !task.archived && (task.stage !== "done" || selected.has(task.id)),
  );
  const needle = search.trim().toLowerCase();
  const visible = available.filter((task) =>
    (task.code + " " + task.title + " " + task.description).toLowerCase().includes(needle),
  );
  const remaining = active ? [] : carryOver(project).filter(({ task }) => !selected.has(task.id));
  const keptDate = active && review?.type === "date" && review.date === date;

  function changed() {
    setInvalid(undefined);
    clearError();
  }

  function choose(id: string, optional?: boolean) {
    const next = new Map(selected);
    if (optional === undefined) next.delete(id);
    else next.set(id, optional);
    setSelected(next);
    changed();
  }

  function submit(start: boolean) {
    if (!goal.trim()) {
      setInvalid("goal");
      goalInput.current?.focus();
      return;
    }
    if (start && !essential) {
      setInvalid("scope");
      setSearch("");
      scope.current?.focus();
      return;
    }
    const target: Review =
      mode === "goal"
        ? { type: "goal" }
        : mode === "date"
          ? { type: "date", date }
          : { type: "sessions", count: Number(sessions) };
    save({
      type: "save",
      projectId: project.id,
      id: plan?.id,
      goal: goal.trim(),
      review: target,
      items: Array.from(selected, ([taskId, optional]) => ({ taskId, optional })),
      start,
    });
  }

  return (
    <Sheet {...dialog} title={active ? "Edit sprint" : "Plan sprint"}>
      <form
        className="sprint-form"
        onSubmit={(event) => {
          event.preventDefault();
          const button = (event.nativeEvent as SubmitEvent).submitter;
          submit(active || button?.getAttribute("value") === "start");
        }}
      >
        <div className="plan-fields">
          <label>
            Sprint goal
            <input
              autoFocus
              required
              ref={goalInput}
              value={goal}
              disabled={dialog.busy}
              placeholder="What will you achieve?"
              aria-invalid={invalid === "goal"}
              aria-describedby={invalid === "goal" ? "goal-error" : undefined}
              onChange={(event) => {
                setGoal(event.target.value);
                changed();
              }}
            />
          </label>
          {invalid === "goal" && (
            <p id="goal-error" role="alert">
              Enter a goal for this sprint.
            </p>
          )}
          {plan?.assessment?.outcome && goal.trim() !== plan.goal && (
            <p className="hint" role="status">
              Changing the goal clears the draft outcome. Your review notes stay.
            </p>
          )}
          <div className={"field-row" + (mode === "goal" ? " goal-only" : "")}>
            <label>
              Plan by
              <span className="sprint-select">
                <select
                  disabled={dialog.busy}
                  value={mode}
                  aria-describedby="review-hint"
                  onChange={(event) => {
                    setMode(event.target.value as Review["type"]);
                    changed();
                  }}
                >
                  <option value="sessions">Work sessions</option>
                  <option value="date">Calendar date</option>
                  <option value="goal">Goal only</option>
                </select>
                <CaretDown aria-hidden />
              </span>
            </label>
            {mode === "date" ? (
              <label>
                Review date
                <input
                  type="date"
                  required
                  min={keptDate ? undefined : localDay()}
                  max="9999-12-31"
                  value={date}
                  disabled={dialog.busy}
                  aria-describedby="review-hint"
                  onChange={(event) => {
                    setDate(event.target.value);
                    changed();
                  }}
                />
              </label>
            ) : mode === "sessions" ? (
              <label>
                Session target
                <input
                  type="number"
                  required
                  min={1}
                  max={999}
                  step={1}
                  value={sessions}
                  disabled={dialog.busy}
                  aria-describedby="review-hint"
                  onChange={(event) => {
                    setSessions(event.target.value);
                    changed();
                  }}
                />
              </label>
            ) : null}
          </div>
          <p className="hint" id="review-hint">
            {mode === "goal"
              ? "Review when you can demonstrate the result or when the goal changes. No date or session target is required."
              : mode === "date"
                ? date && date < localDay() && !keptDate
                  ? "That date has passed. Choose today or a later day."
                  : "You decide when to end the sprint, even if the date passes."
                : "Log each session when you finish working. Days away don’t count."}
          </p>
        </div>
        <div className="plan-tasks">
          <div className="scope-heading" tabIndex={-1} ref={scope}>
            <h3>Tasks</h3>
            <span aria-live="polite">
              {essential} essential · {selected.size - essential} optional
            </span>
          </div>
          {invalid === "scope" && (
            <p role="alert">
              {active
                ? "Keep at least one essential task in the sprint."
                : "Choose at least one essential task before starting a sprint."}
            </p>
          )}
          {remaining.length > 0 && (
            <button
              type="button"
              className="text-action"
              disabled={dialog.busy}
              onClick={() => {
                const next = new Map(selected);
                for (const { task, optional } of remaining) next.set(task.id, optional);
                setSelected(next);
                setSearch("");
                changed();
              }}
            >
              <ArrowBendDownRight aria-hidden /> Carry over {remaining.length} unfinished{" "}
              {remaining.length === 1 ? "task" : "tasks"}
            </button>
          )}
          {available.length > 0 ? (
            <>
              <div className="sprint-search">
                <MagnifyingGlass aria-hidden />
                <input
                  type="search"
                  aria-label="Find tasks"
                  placeholder="Find tasks"
                  value={search}
                  disabled={dialog.busy}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <div className="task-picker" role="group" aria-label="Sprint tasks">
                <TaskPages name="Sprint" tasks={visible} key={search}>
                  {(task) => {
                    const included = selected.has(task.id);
                    const done = task.stage === "done";
                    return (
                      <div key={task.id} className={"pick-task" + (included ? " picked" : "")}>
                        <label>
                          <input
                            type="checkbox"
                            aria-label={"Include " + task.code + " " + task.title}
                            disabled={dialog.busy || done}
                            checked={included}
                            onChange={(event) => choose(task.id, event.target.checked ? false : undefined)}
                          />
                          <span>
                            <small>
                              {task.code} · {columnName(project, task)}
                            </small>
                            {task.title}
                          </span>
                        </label>
                        {included && (
                          <span className="sprint-select">
                            <select
                              aria-label={"Scope for " + task.code}
                              disabled={dialog.busy || done}
                              value={selected.get(task.id) ? "optional" : "essential"}
                              onChange={(event) => choose(task.id, event.target.value === "optional")}
                            >
                              <option value="essential">Essential</option>
                              <option value="optional">Optional</option>
                            </select>
                            <CaretDown aria-hidden />
                          </span>
                        )}
                      </div>
                    );
                  }}
                </TaskPages>
                {!visible.length && (
                  <p className="hint">No matching tasks. Clear the search to see all tasks.</p>
                )}
              </div>
              {available.some((task) => task.stage === "done") && (
                <p className="hint">Completed tasks stay in their original groups.</p>
              )}
            </>
          ) : (
            <p className="hint">
              {active
                ? "Add an open task to change the scope."
                : "Save a draft, then use New task to add work to this project."}
            </p>
          )}
        </div>
        {dialog.error}
        <footer>
          <button type="button" className="subtle" disabled={dialog.busy} onClick={dialog.close}>
            Cancel
          </button>
          {!active && (
            <button type="submit" className="secondary" value="draft" disabled={dialog.busy}>
              Save draft
            </button>
          )}
          <button type="submit" className="primary" value="start" disabled={dialog.busy}>
            {active ? "Save changes" : "Start sprint"}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
