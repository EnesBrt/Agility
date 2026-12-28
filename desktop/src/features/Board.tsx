import { useEffect, useRef, useState } from "react";
import type { PointerEvent, KeyboardEvent } from "react";
import {
  CheckCircle,
  CircleNotch,
  Diamond,
  Flag,
  LineVertical,
  MagnifyingGlass,
  Plus,
  Square,
  Triangle,
  ArrowCounterClockwise,
} from "@phosphor-icons/react";
import { stages, type Stage, type Task, type Project } from "../workspace/client";
import { checkProgress, column, label, stageNames } from "../workspace/view";
import { sprintRoles, type SprintRole } from "../workspace/sprints";
import { BlockMark } from "./Dependencies";
import { blockText } from "../workspace/dependencies";
import { PlanSummary } from "./Planning";
import { planText } from "../workspace/planning";
import { Labels } from "./Labels";
import { matchText } from "../workspace/search";
import { CheckCount } from "./Checks";

const stageIcons = {
  backlog: Square,
  ready: Triangle,
  in_progress: CircleNotch,
  testing: Diamond,
  done: CheckCircle,
};

export function StageLabel({ stage }: { stage: Stage }) {
  const Icon = stageIcons[stage];
  return (
    <span className="stage">
      <Icon
        aria-hidden
        weight={stage === "in_progress" ? "bold" : "regular"}
        className={stage === "in_progress" ? "working" : stage === "done" ? "done" : ""}
      />
      {stageNames[stage]}
    </span>
  );
}

function TaskCode({ task, role }: { task: Task; role?: SprintRole }) {
  return (
    <span className="task-code">
      {task.code}
      {role && (
        <span title={role.label} className="sprint-flag">
          <Flag aria-hidden weight={role.optional ? "regular" : "fill"} />
        </span>
      )}
    </span>
  );
}

function PriorityMark({ task }: { task: Task }) {
  const bars = { low: 1, normal: 2, high: 3 }[task.priority];
  return task.stage === "done" ? (
    <CheckCircle aria-hidden className="done" weight="fill" />
  ) : (
    <span
      aria-hidden
      className={"priority " + task.priority.toLowerCase()}
      title={label(task.priority) + " priority"}
    >
      {[1, 2, 3].map((n) => (
        <LineVertical key={n} weight="bold" className={n <= bars ? "marked" : ""} />
      ))}
    </span>
  );
}

export type BoardProps = {
  project: Project;
  selected?: string;
  onOpen: (task: Task) => void;
  onMove: (task: Task, stage: Stage, before?: string) => void;
  onMoveDialog: (task: Task) => void;
};

function shortcuts(event: KeyboardEvent, props: BoardProps, task: Task, visible?: Task[]) {
  if (event.key.toLowerCase() === "m" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    props.onMoveDialog(task);
    return;
  }
  if (!event.altKey || !event.key.startsWith("Arrow")) return;
  event.preventDefault();
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const destination = stages[stages.indexOf(task.stage) + (event.key === "ArrowLeft" ? -1 : 1)];
    if (destination) props.onMove(task, destination);
  } else {
    const group = column(props.project, task.stage);
    const list = visible ?? group;
    const up = event.key === "ArrowUp";
    const neighbor = list[list.indexOf(task) + (up ? -1 : 1)];
    if (!neighbor) return;
    // A search hides cards but does not renumber positions in the full column.
    const before = up ? neighbor : group[group.indexOf(neighbor) + 1];
    props.onMove(task, task.stage, before?.id);
  }
}

type Pointer = Pick<PointerEvent<HTMLButtonElement>, "clientX" | "clientY" | "currentTarget">;

export function Board(props: BoardProps & { compact?: boolean; onAdd: () => void }) {
  const { project, onOpen, onMove, selected, compact } = props;
  const roles = sprintRoles(project);
  const origin = useRef<{
    pointer: number;
    x: number;
    y: number;
    scroll: number;
    limit: number;
    last: Pointer;
  } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number }>();
  const [drop, setDrop] = useState<{ stage: Stage; index: number; before?: string }>();

  // Use pointer capture for desktop WebViews, which may swallow native HTML
  // drop events. Every gesture addresses a stable card in the full column.
  function destination(e: Pointer) {
    const board = e.currentTarget.closest(".board")!;
    for (const lane of board.querySelectorAll<HTMLElement>(".lane")) {
      const rect = lane.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
        continue;
      const others = Array.from(lane.querySelectorAll<HTMLButtonElement>(".task-card")).filter(
        (el) => el !== e.currentTarget,
      );
      const index = others.findIndex((card) => {
        const bounds = card.getBoundingClientRect();
        return e.clientY < bounds.top + bounds.height / 2;
      });
      return {
        stage: lane.dataset.stage as Stage,
        index: index < 0 ? others.length : index,
        before: others[index]?.dataset.task,
      };
    }
  }

  // Pointer capture disables the webview's default drag scrolling. When a
  // long column is off screen, keep the card and its insertion mark together.
  const draggingId = dragging?.id;
  useEffect(() => {
    if (!draggingId) return;
    let frame: number;
    const scroll = () => {
      const active = origin.current;
      if (!active) return;
      const { last } = active;
      const edge = 48;
      const distance =
        last.clientY < edge ? last.clientY - edge : Math.max(0, last.clientY - (window.innerHeight - edge));
      const speed = Math.sign(distance) * Math.min(14, Math.ceil(Math.abs(distance) / 3));
      const top = Math.max(0, Math.min(active.limit, window.scrollY + speed));
      if (top !== window.scrollY) {
        window.scrollTo(0, top);
        setDragging({
          id: draggingId,
          x: last.clientX - active.x,
          y: last.clientY - active.y + window.scrollY - active.scroll,
        });
        setDrop(destination(last));
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [draggingId]);

  function clear() {
    origin.current = null;
    setDragging(undefined);
    setDrop(undefined);
  }

  function start(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick.current = false;
    if (e.pointerType === "touch") return; // Leave touch scrolling and tap-to-Move intact.
    const { clientX, clientY, currentTarget } = e;
    origin.current = {
      pointer: e.pointerId,
      x: clientX,
      y: clientY,
      scroll: window.scrollY,
      limit: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      last: { clientX, clientY, currentTarget },
    };
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function track(e: PointerEvent<HTMLButtonElement>, task: Task, finish = false) {
    const start = origin.current;
    if (!start || start.pointer !== e.pointerId) return;
    const x = e.clientX - start.x,
      y = e.clientY - start.y;
    if (!suppressClick.current && Math.hypot(x, y) < 5) {
      if (finish) clear();
      return;
    }
    suppressClick.current = true;
    const next = destination(e);
    if (finish) {
      clear();
      if (next && (next.stage !== task.stage || next.index !== column(project, task.stage).indexOf(task))) {
        onMove(task, next.stage, next.before);
      }
      return;
    }
    start.last = { clientX: e.clientX, clientY: e.clientY, currentTarget: e.currentTarget };
    setDragging({ id: task.id, x, y: y + window.scrollY - start.scroll });
    setDrop(next);
  }

  return (
    <div className={"board" + (compact ? " compact" : "")}>
      {stages.map((stage) => {
        const tasks = column(project, stage);
        const target = drop?.stage === stage ? drop : undefined;
        return (
          <section
            key={stage}
            className={"lane" + (target ? " receiving" : "")}
            data-stage={stage}
            aria-label={stageNames[stage]}
          >
            <h3>
              <StageLabel stage={stage} />
              {!compact && <small>{tasks.length}</small>}
            </h3>
            {tasks.map((task) => (
              <button
                type="button"
                key={task.id}
                id={"task-" + task.id}
                data-task={task.id}
                className={[
                  "task-card",
                  selected === task.id ? "selected" : "",
                  dragging?.id === task.id ? "dragging" : "",
                  target?.before === task.id ? "drop-before" : "",
                ].join(" ")}
                style={
                  dragging?.id === task.id
                    ? { transform: "translate(" + dragging.x + "px, " + dragging.y + "px)" }
                    : undefined
                }
                aria-label={[
                  task.code,
                  task.title,
                  label(task.priority) + " priority",
                  stageNames[task.stage],
                  ...(task.checks.length ? [checkProgress(task).text] : []),
                  roles.get(task.id)?.label,
                  blockText(props.project, task),
                  planText(task),
                  ...task.labels,
                ]
                  .filter(Boolean)
                  .join(", ")}
                title={label(task.kind) + " · " + label(task.priority) + " priority · Press M to move"}
                aria-keyshortcuts="M Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
                onKeyDown={(e) => {
                  if (e.key === "Escape" && origin.current) {
                    suppressClick.current = true;
                    clear();
                  } else if (!origin.current) shortcuts(e, props, task);
                }}
                onPointerDown={start}
                onPointerMove={(e) => track(e, task)}
                onPointerUp={(e) => track(e, task, true)}
                onPointerCancel={clear}
                onLostPointerCapture={clear}
                onClick={(e) => {
                  if (e.detail === 0 || !suppressClick.current) onOpen(task);
                }}
              >
                <span className="card-meta">
                  <TaskCode task={task} role={roles.get(task.id)} />
                  <PriorityMark task={task} />
                </span>
                <strong>{task.title}</strong>
                <BlockMark task={task} project={props.project} />
                {!compact && <PlanSummary task={task} />}
                {!compact && <Labels labels={task.labels} limit={2} />}
                <CheckCount task={task} />
                {!compact && (
                  <span className="card-details">
                    {label(task.kind)} · {label(task.priority)} priority
                  </span>
                )}
              </button>
            ))}
            {target && !target.before && <div className="drop-end" />}
            {!tasks.length && stage === "backlog" && (
              <button className="add-to-lane" onClick={props.onAdd}>
                <Plus />
                Add to Backlog
              </button>
            )}
            {!tasks.length && !compact && stage !== "backlog" && <span className="empty-lane">No tasks</span>}
          </section>
        );
      })}
    </div>
  );
}

export function Backlog(props: BoardProps & { onRestore: (t: Task) => void; onAdd: () => void }) {
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const { project } = props;
  const roles = sprintRoles(project);
  const matches = matchText(query);
  const visible = project.tasks.filter(
    (t) => (archived ? t.archived : !t.archived && t.stage !== "done") && matches(t, project),
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1 tabIndex={-1} id="backlog-title">
          Backlog
        </h1>
        <label className="search">
          <MagnifyingGlass aria-hidden />
          <input
            type="search"
            aria-label="Find tasks"
            placeholder="Find tasks"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="tabs">
        <button aria-pressed={!archived} onClick={() => setArchived(false)}>
          Open tasks
        </button>
        <button aria-pressed={archived} onClick={() => setArchived(true)}>
          Archived
        </button>
      </div>
      {!visible.length && (
        <div className="empty">
          <h2>{query ? "No matching tasks" : archived ? "No archived tasks" : "Your backlog is empty"}</h2>
          {query ? (
            <button className="secondary" onClick={() => setQuery("")}>
              Clear search
            </button>
          ) : (
            !archived && (
              <button className="secondary" onClick={props.onAdd}>
                <Plus />
                Add a task
              </button>
            )
          )}
        </div>
      )}
      {(archived ? ["Archived" as const] : stages).map((stage) => {
        const tasks = visible.filter((t) => archived || t.stage === stage);
        return (
          tasks.length > 0 && (
            <section className="list-group" key={stage}>
              <h3>
                {stage === "Archived" ? "Archived tasks" : <StageLabel stage={stage} />}
                <small>{tasks.length}</small>
              </h3>
              {tasks.map((t) => (
                <div className="list-row" key={t.id}>
                  <button
                    id={"task-" + t.id}
                    className="row-title"
                    aria-label={[
                      t.code,
                      t.title,
                      label(t.kind),
                      label(t.priority) + " priority",
                      archived ? "Archived" : stageNames[t.stage],
                      ...(t.checks.length ? [checkProgress(t).text] : []),
                      roles.get(t.id)?.label,
                      blockText(project, t),
                      planText(t),
                      ...t.labels,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    aria-keyshortcuts={
                      archived ? undefined : "M Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
                    }
                    onClick={() => props.onOpen(t)}
                    onKeyDown={(e) => {
                      if (!archived) shortcuts(e, props, t, tasks);
                    }}
                  >
                    <TaskCode task={t} role={roles.get(t.id)} />
                    <strong>
                      {t.title}
                      <BlockMark task={t} project={project} />
                      <PlanSummary task={t} />
                      <Labels labels={t.labels} limit={3} />
                      <CheckCount task={t} />
                    </strong>
                    <span>{label(t.kind)}</span>
                    <span>{label(t.priority)}</span>
                  </button>
                  {archived ? (
                    <button
                      className="text-action"
                      aria-label={"Restore " + t.code}
                      onClick={() => props.onRestore(t)}
                    >
                      <ArrowCounterClockwise />
                      Restore
                    </button>
                  ) : (
                    <button
                      className="text-action"
                      aria-label={"Move " + t.code}
                      onClick={() => props.onMoveDialog(t)}
                    >
                      Move
                    </button>
                  )}
                </div>
              ))}
            </section>
          )
        );
      })}
    </div>
  );
}
