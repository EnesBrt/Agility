import { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarBlank,
  CaretDown,
  CheckCircle,
  Flag,
  HourglassMedium,
  PencilSimple,
  Plus,
  Target as TargetIcon,
} from "@phosphor-icons/react";
import type { Project, Sprint, Task, WorkSession } from "../workspace/client";
import {
  carryOver,
  currentSprint,
  localDay,
  outcomeLabels,
  progress,
  reviewLabel,
  reviewPrompt,
  sessionCount,
  shortSessionCount,
  sprintRows,
} from "../workspace/sprints";
import { checkProgress, columnName } from "../workspace/view";
import { StageLabel } from "./Board";
import { BlockMark } from "./Dependencies";
import { blockText } from "../workspace/dependencies";
import { CheckCount } from "./Checks";
import { SessionLog } from "./WorkSessions";
import { ReviewNotes } from "./SprintReview";

function useReviewPrompt(sprint: Sprint | undefined) {
  const [today, setToday] = useState(() => localDay());
  const calendar = sprint?.review.type === "date" && sprint.startedAt !== null;
  useEffect(() => {
    if (!calendar) return;
    const refresh = () => setToday(localDay());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [calendar]);
  return sprint ? reviewPrompt(sprint, today) : "";
}

function indexTasks(project: Project) {
  return new Map(project.tasks.map((task) => [task.id, task]));
}

function progressText({ done, total }: ReturnType<typeof progress>) {
  return total === 0
    ? "No essential tasks"
    : done + " of " + total + " essential " + (total === 1 ? "task" : "tasks") + " done";
}

export function SprintStrip({ project, open }: { project: Project; open: () => void }) {
  const sprint = currentSprint(project);
  const prompt = useReviewPrompt(sprint);
  if (!sprint) return null;
  const draft = sprint.startedAt === null;
  const name = "Sprint " + sprint.number + (draft ? " · Draft" : "");
  const status = draft
    ? sprint.items.length + " selected"
    : progressText(progress(sprintRows(sprint, indexTasks(project))));
  const detail = prompt || shortSessionCount(sprint);
  const description = detail ? status + " · " + detail : status;
  return (
    <button className="sprint-strip" aria-label={[name, sprint.goal, description].join(", ")} onClick={open}>
      <Flag aria-hidden weight={draft ? "regular" : "fill"} />
      <strong>{name}</strong>
      <span>{sprint.goal}</span>
      <small>{description}</small>
      <ArrowRight aria-hidden />
    </button>
  );
}

type Interactions = { onOpen: (task: Task) => void; onMoveDialog: (task: Task) => void };

function TaskList({
  project,
  title,
  tasks,
  onOpen,
  onMoveDialog,
}: Interactions & { project: Project; title: string; tasks: Task[] }) {
  if (!tasks.length) return null;
  return (
    <section className="sprint-list" aria-label={title}>
      <h2>
        {title} <small>{tasks.length}</small>
      </h2>
      {tasks.map((task) => (
        <button
          key={task.id}
          id={"task-" + task.id}
          className="sprint-task"
          onClick={() => onOpen(task)}
          aria-label={[
            task.code,
            task.title,
            columnName(project, task),
            ...(blockText(project, task) ? [blockText(project, task)] : []),
            ...(task.checks.length ? [checkProgress(task).text] : []),
          ].join(", ")}
          aria-keyshortcuts="M"
          onKeyDown={(event) => {
            if (event.key.toLowerCase() === "m" && !event.ctrlKey && !event.metaKey && !event.altKey) {
              event.preventDefault();
              onMoveDialog(task);
            }
          }}
        >
          <small>{task.code}</small>
          <strong>
            {task.title}
            <BlockMark task={task} project={project} />
            <CheckCount task={task} />
          </strong>
          <StageLabel stage={task.stage} name={columnName(project, task)} />
          <ArrowRight aria-hidden />
        </button>
      ))}
    </section>
  );
}

function Target({ sprint, prompt }: { sprint: Sprint; prompt?: string }) {
  const draft = sprint.startedAt === null;
  return (
    <>
      {sprint.review.type === "goal" && (
        <span className="sprint-target">
          <TargetIcon aria-hidden />
          Goal only
        </span>
      )}
      {sprint.review.type === "date" && (
        <span className="sprint-target">
          <CalendarBlank aria-hidden />
          {sprint.endedAt === null ? "Review on " : "Planned for "}
          {reviewLabel(sprint.review)}
        </span>
      )}
      {(!draft || sprint.review.type === "sessions") && (
        <span className="sprint-target">
          <HourglassMedium aria-hidden />
          {draft ? "Target of " + reviewLabel(sprint.review) : sessionCount(sprint)}
        </span>
      )}
      {prompt && <strong className="target-reached">{prompt}</strong>}
    </>
  );
}

function PastSprint({ sprint, tasks }: { sprint: Sprint; tasks: Map<string, Task> }) {
  const rows = sprintRows(sprint, tasks);
  if (sprint.endedAt === null) return null;
  return (
    <details>
      <summary>
        <CaretDown aria-hidden />
        <span>
          <small>
            Sprint {sprint.number} · Ended{" "}
            {new Date(sprint.endedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
          </small>
          <strong>{sprint.goal}</strong>
        </span>
        <span className="past-result">
          {sprint.assessment?.outcome ? (
            <b className={sprint.assessment.outcome === "met" ? "met" : ""}>
              {outcomeLabels[sprint.assessment.outcome]}
            </b>
          ) : (
            <b>No review recorded</b>
          )}
          {progressText(progress(rows))}
        </span>
      </summary>
      <div className="past-targets">
        <Target sprint={sprint} />
      </div>
      {sprint.assessment && <ReviewNotes assessment={sprint.assessment} />}
      <SessionLog sprint={sprint} />
      {rows.map(({ task, title, stage, optional, columnAtEnd }) => (
        <div className="past-task" key={task.id}>
          <small>{task.code}</small>
          <span>{title}</span>
          <small>{optional ? "Optional" : "Essential"}</small>
          <StageLabel stage={stage} name={columnAtEnd} />
        </div>
      ))}
    </details>
  );
}

export function SprintPage({
  project,
  plan,
  finish,
  log,
  remove,
  add,
  ...interactions
}: Interactions & {
  project: Project;
  plan: () => void;
  finish: (sprint: Sprint) => void;
  log: (sprint: Sprint) => void;
  remove: (sprint: Sprint, entry: WorkSession) => void;
  add: () => void;
}) {
  const sprint = currentSprint(project);
  const past = project.sprints.filter((item) => item.endedAt !== null);
  const tasks = indexTasks(project);
  const rows = sprint ? sprintRows(sprint, tasks) : [];
  const open = project.tasks.filter((task) => !task.archived && task.stage !== "done");
  const active = sprint?.startedAt != null;
  const stats = progress(rows);
  const complete = stats.total > 0 && stats.done === stats.total;
  const prompt = useReviewPrompt(sprint);
  const ready = active && (complete || !!prompt || sprint.review.type === "goal");
  const remaining = sprint ? 0 : carryOver(project).length;
  const needsTask = !stats.total && !open.length;
  return (
    <div className="page sprint-page">
      {sprint ? (
        <>
          <section className="sprint-head">
            <div className="sprint-caption">
              <strong>
                <Flag aria-hidden weight={active ? "fill" : "regular"} />
                Sprint {sprint.number} · {active ? "Active" : "Draft"}
              </strong>
              <Target sprint={sprint} prompt={prompt} />
            </div>
            <h1 tabIndex={-1} id="sprint-title">
              {sprint.goal}
            </h1>
            {active && stats.total > 0 ? (
              <div className={"sprint-progress" + (complete ? " complete" : "")}>
                <span>
                  {complete && <CheckCircle weight="fill" aria-hidden />}
                  {progressText(stats)}
                </span>
                <div
                  role="progressbar"
                  aria-label="Essential tasks"
                  aria-valuenow={stats.done}
                  aria-valuemin={0}
                  aria-valuemax={stats.total}
                  aria-valuetext={progressText(stats)}
                >
                  <div style={{ width: (stats.done / stats.total) * 100 + "%" }} />
                </div>
              </div>
            ) : (
              <p>
                {stats.total
                  ? "Start the sprint when you’re ready. Each task keeps its place on the board."
                  : open.length
                    ? "Choose an essential task to work toward this goal."
                    : "Add an open task to plan the work for this goal."}
              </p>
            )}
            <div className="actions">
              {active && (
                <button className={ready || needsTask ? "secondary" : "primary"} onClick={() => log(sprint)}>
                  <Plus aria-hidden /> Log session
                </button>
              )}
              {needsTask && (
                <button className="primary" onClick={add}>
                  <Plus aria-hidden />
                  Add a task
                </button>
              )}
              <button
                className={needsTask || (active && stats.total) ? "secondary" : "primary"}
                onClick={plan}
              >
                <PencilSimple aria-hidden />
                {active ? "Edit sprint" : "Continue planning"}
              </button>
              <button
                className={ready ? "primary" : active ? "secondary" : "subtle"}
                onClick={() => finish(sprint)}
              >
                {active ? (sprint.assessment ? "Continue review" : "Review sprint") : "Discard plan"}
              </button>
            </div>
          </section>
          {active && <SessionLog key={sprint.id} sprint={sprint} remove={(entry) => remove(sprint, entry)} />}
          <TaskList
            project={project}
            title="Essential"
            tasks={rows.filter((row) => !row.optional).map((row) => row.task)}
            {...interactions}
          />
          <TaskList
            project={project}
            title="Optional"
            tasks={rows.filter((row) => row.optional).map((row) => row.task)}
            {...interactions}
          />
        </>
      ) : (
        <>
          <section className="sprint-head sprint-intro">
            <div>
              <h1 tabIndex={-1} id="sprint-title">
                {past.length ? "Plan your next sprint" : "Plan your first sprint"}
              </h1>
              <p>
                Pick one goal and the tasks you need. Review after a few sessions, on a date, or when you can
                show the result.
              </p>
              {!!remaining && (
                <p>
                  {remaining === 1 ? "One unfinished task is" : remaining + " unfinished tasks are"} available
                  to carry over.
                </p>
              )}
              {past[0]?.assessment?.improvement && (
                <div className="next-experiment">
                  <strong>Try next time</strong>
                  <span>{past[0].assessment.improvement}</span>
                </div>
              )}
              <div className="actions">
                <button className="primary" onClick={plan}>
                  <Flag weight="fill" aria-hidden />
                  Plan sprint
                </button>
                {!open.length && (
                  <button className="secondary" onClick={add}>
                    <Plus aria-hidden />
                    Add a task
                  </button>
                )}
              </div>
            </div>
            <img src="/sapphire-bird.png" alt="" draggable={false} />
          </section>
          {!past.length && <TaskList project={project} title="Open tasks" tasks={open} {...interactions} />}
        </>
      )}
      {past.length > 0 && (
        <section className="sprint-history">
          <h2>Past sprints</h2>
          {past.map((item) => (
            <PastSprint key={item.id} sprint={item} tasks={tasks} />
          ))}
        </section>
      )}
    </div>
  );
}
