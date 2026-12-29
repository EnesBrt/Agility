import { TaskPages } from "./TaskPages";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent, KeyboardEvent, RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  CircleNotch,
  Diamond,
  Flag,
  MagnifyingGlass,
  Plus,
  Square,
  Triangle,
  ArrowCounterClockwise,
} from "@phosphor-icons/react";
import { type Stage, type Task, type Project } from "../workspace/client";
import { checkProgress, column, columnKey, columnName, label, stageNames } from "../workspace/view";
import { sprintRoles, type SprintRole } from "../workspace/sprints";
import { BlockMark } from "./Dependencies";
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

export function StageLabel({ stage, name }: { stage: Stage; name?: string | null }) {
  const Icon = stageIcons[stage];
  return (
    <span
      className="stage"
      title={name && name !== stageNames[stage] ? stageNames[stage] + " stage" : undefined}
    >
      <Icon
        aria-hidden
        weight={stage === "in_progress" ? "bold" : "regular"}
        className={stage === "in_progress" ? "working" : stage === "done" ? "done" : ""}
      />
      {name ?? stageNames[stage]}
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
        <span key={n} className={n <= bars ? "marked" : ""} />
      ))}
    </span>
  );
}

export type BoardProps = {
  project: Project;
  selected?: string;
  reveal?: string;
  onOpen: (task: Task) => void;
  onMove: (task: Task, stage: Stage, before?: string, columnId?: string) => void;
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
    const index = props.project.columns.findIndex((c) => c.id === columnKey(task));
    const destination = props.project.columns[index + (event.key === "ArrowLeft" ? -1 : 1)];
    if (destination)
      props.onMove(
        task,
        destination.stage,
        undefined,
        destination.id === destination.stage ? undefined : destination.id,
      );
  } else {
    const group = column(props.project, columnKey(task));
    const list = visible ?? group;
    const up = event.key === "ArrowUp";
    const neighbor = list[list.indexOf(task) + (up ? -1 : 1)];
    if (!neighbor) return;
    // A search hides cards but does not renumber positions in the full column.
    const before = up ? neighbor : group[group.indexOf(neighbor) + 1];
    props.onMove(task, task.stage, before?.id, task.columnId ?? undefined);
  }
}

// Desktop scrollbars can stay hidden until the first scroll gesture.
function ScrollColumns({ board, count }: { board: RefObject<HTMLDivElement | null>; count: number }) {
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);
  const measure = useCallback(() => {
    const node = board.current;
    if (!node) return;
    setLeft(node.scrollLeft > 1);
    setRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
  }, [board]);
  useEffect(() => {
    const node = board.current!;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", measure);
    };
  }, [board, count, measure]);
  if (!left && !right) return null;
  function pan(direction: number) {
    if (direction < 0 ? !left : !right) return;
    const node = board.current!;
    const first = node.children[0]!.getBoundingClientRect();
    const second = node.children[1]!.getBoundingClientRect();
    node.scrollLeft += direction * (second.left - first.left);
    // WebView2 can defer scroll events until a later paint. Keep both
    // controls usable even when the next click precedes that event.
    measure();
  }
  return (
    <div
      className="column-nav"
      role="group"
      aria-label="Scroll board"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        pan(event.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <button
        className="icon"
        type="button"
        aria-disabled={!left}
        tabIndex={left ? 0 : -1}
        onClick={() => pan(-1)}
        aria-label="Scroll board left"
      >
        <ArrowLeft aria-hidden />
      </button>
      <span>{count} columns</span>
      <button
        className="icon"
        type="button"
        aria-disabled={!right}
        tabIndex={right ? 0 : -1}
        onClick={() => pan(1)}
        aria-label="Scroll board right"
      >
        <ArrowRight aria-hidden />
      </button>
    </div>
  );
}

type Pointer = Pick<PointerEvent<HTMLButtonElement>, "clientX" | "clientY" | "currentTarget">;

export function Board(props: BoardProps & { compact?: boolean; onAdd: () => void }) {
  const { project, onOpen, onMove, selected, compact } = props;
  const boardRef = useRef<HTMLDivElement>(null);
  const extended = project.columns.length > 5;
  const roles = sprintRoles(project);
  const LaneHeading = compact ? "h3" : "h2";
  const origin = useRef<{
    pointer: number;
    x: number;
    y: number;
    scroll: number;
    left: number;
    maxLeft: number;
    limit: number;
    last: Pointer;
  } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number }>();
  const [drop, setDrop] = useState<{
    stage: Stage;
    key: string;
    index: number;
    before?: string;
    end: boolean;
  }>();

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
      const range = lane.querySelector<HTMLSelectElement>(".task-pages")?.dataset;
      return {
        stage: lane.dataset.stage as Stage,
        key: lane.dataset.column!,
        index: Number(range?.offset ?? 0) + (index < 0 ? others.length : index),
        before: others[index]?.dataset.task ?? range?.next,
        end: index < 0,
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
      const board = last.currentTarget.closest<HTMLElement>(".board")!;
      const bounds = board.getBoundingClientRect();
      const deltaX =
        last.clientX < bounds.left + edge
          ? last.clientX - bounds.left - edge
          : Math.max(0, last.clientX - bounds.right + edge);
      const left = Math.min(
        active.maxLeft,
        Math.max(0, board.scrollLeft + Math.sign(deltaX) * Math.min(14, Math.ceil(Math.abs(deltaX) / 3))),
      );
      if (top !== window.scrollY || left !== board.scrollLeft) {
        if (top !== window.scrollY) window.scrollTo(0, top);
        board.scrollLeft = left;
        setDragging({
          id: draggingId,
          x: last.clientX - active.x + board.scrollLeft - active.left,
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
    const board = currentTarget.closest<HTMLElement>(".board")!;
    origin.current = {
      left: board.scrollLeft,
      maxLeft: Math.max(0, board.scrollWidth - board.clientWidth),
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
      if (
        next &&
        (next.key !== columnKey(task) || next.index !== column(project, columnKey(task)).indexOf(task))
      ) {
        onMove(task, next.stage, next.before, next.key === next.stage ? undefined : next.key);
      }
      return;
    }
    start.last = { clientX: e.clientX, clientY: e.clientY, currentTarget: e.currentTarget };
    const board = e.currentTarget.closest<HTMLElement>(".board")!;
    setDragging({ id: task.id, x: x + board.scrollLeft - start.left, y: y + window.scrollY - start.scroll });
    setDrop(next);
  }

  const grid = (
    <div
      ref={boardRef}
      className={"board" + (compact ? " compact" : "") + (extended ? " extended" : "")}
      style={
        extended
          ? { gridTemplateColumns: "repeat(" + project.columns.length + ",minmax(12rem,1fr))" }
          : undefined
      }
    >
      {project.columns.map(({ id, stage, name, limit }) => {
        const tasks = column(project, id);
        const target = drop?.key === id ? drop : undefined;
        return (
          <section
            key={id}
            data-column={id}
            className={"lane" + (target ? " receiving" : "")}
            data-stage={stage}
            aria-label={name}
          >
            <LaneHeading>
              <StageLabel stage={stage} name={name} />{" "}
              {limit !== null ? (
                <>
                  <small
                    aria-hidden
                    className={
                      "column-count" +
                      (tasks.length > limit ? " over" : tasks.length === limit ? " full" : "")
                    }
                    title={"Work in progress · " + tasks.length + " of " + limit}
                  >
                    {tasks.length}/{limit}
                  </small>
                  <span className="sr-only">
                    {tasks.length} {tasks.length === 1 ? "task" : "tasks"}, limit {limit}
                    {tasks.length > limit && ", over limit"}
                  </span>
                </>
              ) : (
                !compact && <small>{tasks.length}</small>
              )}
            </LaneHeading>
            <TaskPages name={name} tasks={tasks} reveal={props.reveal}>
              {(task) => (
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
                  </span>{" "}
                  <strong>{task.title}</strong> <BlockMark task={task} project={props.project} />{" "}
                  {!compact && <PlanSummary task={task} />}{" "}
                  {!compact && <Labels labels={task.labels} limit={2} />} <CheckCount task={task} />
                  {!compact && (
                    <span className="card-details">
                      {label(task.kind)} · {label(task.priority)} priority
                    </span>
                  )}{" "}
                  <span className="sr-only">
                    {[
                      compact && label(task.priority) + " priority",
                      name,
                      task.checks.length > 0 && checkProgress(task).text,
                      roles.get(task.id)?.label,
                      compact && planText(task),
                      compact && task.labels.join(", "),
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </button>
              )}
            </TaskPages>
            {target?.end && <div className="drop-end" />}
            {!tasks.length && id === "backlog" && (
              <button className="add-to-lane" onClick={props.onAdd}>
                <Plus />
                Add to {name}
              </button>
            )}
            {!tasks.length && !compact && id !== "backlog" && <span className="empty-lane">No tasks</span>}
          </section>
        );
      })}
    </div>
  );
  const scroll = <ScrollColumns board={boardRef} count={project.columns.length} />;
  return (
    <>
      {compact ? (
        scroll
      ) : (
        <div className="board-tools">
          <span>
            Drag a card or press <kbd>M</kbd> to move.
          </span>
          <span>
            <kbd>{/Mac/.test(navigator.platform) ? "Option" : "Alt"}</kbd> + arrows to reorder or change
            columns.
          </span>
          {scroll}
        </div>
      )}
      {grid}
    </>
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
      {(archived ? [null] : project.columns).map((lane) => {
        const tasks = visible.filter((t) => !lane || columnKey(t) === lane.id);
        return (
          tasks.length > 0 && (
            <section className="list-group" key={lane?.id ?? "archived"}>
              <h2>
                {!lane ? "Archived tasks" : <StageLabel stage={lane.stage} name={lane.name} />}
                <small>{tasks.length}</small>
              </h2>
              <TaskPages key={query} name={lane?.name ?? "Archived"} tasks={tasks} reveal={props.reveal}>
                {(t) => (
                  <div className="list-row" key={t.id}>
                    <button
                      id={"task-" + t.id}
                      className="row-title"
                      aria-keyshortcuts={
                        archived ? undefined : "M Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
                      }
                      onClick={() => props.onOpen(t)}
                      onKeyDown={(e) => {
                        if (!archived) shortcuts(e, props, t, tasks);
                      }}
                    >
                      <TaskCode task={t} role={roles.get(t.id)} />{" "}
                      <strong>
                        {t.title} <BlockMark task={t} project={project} /> <PlanSummary task={t} />{" "}
                        <Labels labels={t.labels} limit={3} />
                        <CheckCount task={t} />
                      </strong>{" "}
                      <span>{label(t.kind)}</span> <span>{label(t.priority)}</span>{" "}
                      <span className="sr-only">
                        {[
                          "priority",
                          archived ? "Archived" : columnName(project, t),
                          t.checks.length > 0 && checkProgress(t).text,
                          roles.get(t.id)?.label,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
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
                )}
              </TaskPages>
            </section>
          )
        );
      })}
    </div>
  );
}
