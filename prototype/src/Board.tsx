import { useRef, useState } from "react";
import type { PointerEvent, KeyboardEvent } from "react";
import {
  CheckCircle,
  CircleNotch,
  Diamond,
  LineVertical,
  MagnifyingGlass,
  Plus,
  Square,
  Triangle,
  ArrowCounterClockwise,
} from "@phosphor-icons/react";
import { column, stages, type Stage, type Task, type Project } from "./workspace";

const stageIcons = {
  Backlog: Square,
  Ready: Triangle,
  "In Progress": CircleNotch,
  Testing: Diamond,
  Done: CheckCircle,
};

export function StageLabel({ stage }: { stage: Stage }) {
  const Icon = stageIcons[stage];
  return (
    <span className="stage">
      <Icon
        aria-hidden
        weight={stage === "In Progress" ? "bold" : "regular"}
        className={stage === "In Progress" ? "working" : stage === "Done" ? "done" : ""}
      />
      {stage}
    </span>
  );
}

function PriorityMark({ task }: { task: Task }) {
  const bars = { Low: 1, Normal: 2, High: 3 }[task.priority];
  return task.stage === "Done" ? (
    <CheckCircle aria-hidden className="done" weight="fill" />
  ) : (
    <span
      aria-hidden
      className={"priority " + task.priority.toLowerCase()}
      title={task.priority + " priority"}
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
  onMove: (task: Task, stage: Stage, index?: number) => void;
  onMoveDialog: (task: Task) => void;
};

function shortcuts(event: KeyboardEvent, props: BoardProps, task: Task) {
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
    const index = group.indexOf(task) + (event.key === "ArrowUp" ? -1 : 1);
    if (index >= 0 && index < group.length) props.onMove(task, task.stage, index);
  }
}

export function Board(props: BoardProps & { compact?: boolean; onAdd: () => void }) {
  const { project, onOpen, onMove, selected, compact } = props;
  const origin = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number }>();
  const [drop, setDrop] = useState<{ stage: Stage; index: number; before?: string }>();

  // Use pointer capture for desktop WebViews, which may swallow native HTML
  // drop events. The same normalized index is used by the keyboard Move form.
  function destination(e: PointerEvent<HTMLButtonElement>) {
    const board = e.currentTarget.closest(".board")!;
    for (const lane of board.querySelectorAll<HTMLElement>(".lane")) {
      const rect = lane.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      )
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
        before: others[index]?.id,
      };
    }
  }

  function clear() {
    origin.current = null;
    setDragging(undefined);
    setDrop(undefined);
  }

  function start(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick.current = false;
    if (e.pointerType === "touch") return; // Leave touch scrolling and tap-to-Move intact.
    origin.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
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
      if (
        next &&
        (next.stage !== task.stage || next.index !== column(project, task.stage).indexOf(task))
      ) {
        onMove(task, next.stage, next.index);
      }
      return;
    }
    setDragging({ id: task.id, x, y });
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
            aria-label={stage}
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
                className={[
                  "task-card",
                  selected === task.id ? "selected" : "",
                  dragging?.id === task.id ? "dragging" : "",
                  target?.before === "task-" + task.id ? "drop-before" : "",
                ].join(" ")}
                style={
                  dragging?.id === task.id
                    ? { transform: "translate(" + dragging.x + "px, " + dragging.y + "px)" }
                    : undefined
                }
                aria-label={[task.id, task.title, task.priority + " priority", task.stage].join(", ")}
                title={task.type + " · " + task.priority + " priority · Press M to move"}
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
                  {task.id}
                  <PriorityMark task={task} />
                </span>
                <strong>{task.title}</strong>
                {!compact && (
                  <span className="card-details">
                    {task.type} · {task.priority} priority
                  </span>
                )}
              </button>
            ))}
            {target && !target.before && <div className="drop-end" />}
            {!tasks.length && stage === "Backlog" && (
              <button className="add-to-lane" onClick={props.onAdd}>
                <Plus />
                New task
              </button>
            )}
            {!tasks.length && !compact && stage !== "Backlog" && (
              <span className="empty-lane">No tasks</span>
            )}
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
  const visible = project.tasks.filter(
    (t) =>
      (archived ? t.archived : !t.archived && t.stage !== "Done") &&
      (t.id + " " + t.title + " " + t.description).toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1>Backlog</h1>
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
          <h2>
            {query ? "No matching tasks" : archived ? "No archived tasks" : "Your backlog is empty"}
          </h2>
          {query ? (
            <button className="secondary" onClick={() => setQuery("")}>
              Clear search
            </button>
          ) : (
            !archived && (
              <button className="primary" onClick={props.onAdd}>
                <Plus />
                New task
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
                    onClick={() => props.onOpen(t)}
                    onKeyDown={(e) => {
                      if (!archived) shortcuts(e, props, t);
                    }}
                  >
                    <span>{t.id}</span>
                    <strong>{t.title}</strong>
                    <span>{t.type}</span>
                    <span>{t.priority}</span>
                  </button>
                  {archived ? (
                    <button className="text-action" onClick={() => props.onRestore(t)}>
                      <ArrowCounterClockwise />
                      Restore
                    </button>
                  ) : (
                    <button
                      className="text-action"
                      aria-label={"Move " + t.id}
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
