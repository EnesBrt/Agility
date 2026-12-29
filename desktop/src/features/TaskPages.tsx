import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Task } from "../workspace/client";

const size = 50;

// Keep just one range of a long list in the webview. Filtering, selection,
// drag targets and keyboard reordering still use the full ordered list.
export function TaskPages({
  tasks,
  name,
  reveal,
  children,
}: {
  tasks: Task[];
  name: string;
  reveal?: string;
  children: (task: Task) => ReactNode;
}) {
  const [selected, select] = useState(0);
  const picker = useRef<HTMLSelectElement>(null);
  const pages = Math.ceil(tasks.length / size);
  const target = reveal ? tasks.findIndex((t) => t.id === reveal) : -1;
  const page = target < 0 ? Math.max(0, Math.min(selected, pages - 1)) : Math.floor(target / size);
  // A move or new task may land outside the current range. Remember the
  // resulting page after the parent has handed focus to the new card.
  useLayoutEffect(() => {
    if (selected !== page) select(page);
  }, [page, selected]);

  if (pages <= 1) return tasks.map(children);
  const start = page * size;
  const end = Math.min(start + size, tasks.length);
  return (
    <>
      <select
        ref={picker}
        className="task-pages"
        aria-label={name + " task range"}
        data-offset={start}
        data-next={tasks[end]?.id}
        value={page}
        onChange={(event) => select(Number(event.target.value))}
      >
        {Array.from({ length: pages }, (_, i) => (
          <option key={i} value={i}>
            {i * size + 1}
            {i * size + 1 < tasks.length && "–" + Math.min((i + 1) * size, tasks.length)} of {tasks.length}
          </option>
        ))}
      </select>
      {tasks.slice(start, end).map(children)}
      {end < tasks.length && (
        <button
          type="button"
          className="next-tasks text-action"
          onClick={() => {
            select(page + 1);
            picker.current?.focus();
          }}
        >
          Next {Math.min(size, tasks.length - end)} in {name}
        </button>
      )}
    </>
  );
}
