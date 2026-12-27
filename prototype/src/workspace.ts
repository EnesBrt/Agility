export const stages = ["Backlog", "Ready", "In Progress", "Testing", "Done"] as const;
export const types = ["Idea", "Feature", "Bug"] as const;
export const priorities = ["Low", "Normal", "High"] as const;
export type Stage = (typeof stages)[number];
export type Priority = (typeof priorities)[number];
export type TaskType = (typeof types)[number];
export type Note = { result: string; next: string; reference: string };
export type Details = { title: string; description: string; type: TaskType; priority: Priority };
export type Task = Details & {
  id: string;
  stage: Stage;
  archived?: boolean;
  started?: number;
  paused?: number;
  note?: Note & { saved: number };
  draft?: Note;
};
export type Project = {
  id: string;
  name: string;
  goal: string;
  archived?: boolean;
  tasks: Task[];
};
export type Workspace = { projects: Project[]; focus?: string };

export const emptyNote: Note = { result: "", next: "", reference: "" };
export const emptyDetails: Details = { title: "", description: "", type: "Idea", priority: "Normal" };
export const eligible = (stage: Stage) => stage === "In Progress" || stage === "Testing";
export const active = (w: Workspace) => w.projects.filter((p) => !p.archived);
export const column = (p: Project, stage: Stage) =>
  p.tasks.filter((t) => !t.archived && t.stage === stage);
export const openCount = (p: Project) => p.tasks.filter((t) => !t.archived && t.stage !== "Done").length;
export const findTask = (w: Workspace, id?: string) =>
  id
    ? w.projects.find((p) => p.tasks.some((t) => t.id === id))?.tasks.find((t) => t.id === id)
    : undefined;

export function suggestion(projects: Project[]) {
  return projects
    .filter((p) => !p.archived)
    .flatMap((project) =>
      project.tasks.filter((t) => !t.archived && eligible(t.stage)).map((task) => ({ project, task })),
    )
    .sort((a, b) => (b.task.started ?? 0) - (a.task.started ?? 0))[0];
}

export function projectCode(w: Workspace, name: string) {
  const letters =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 2) || "P";
  let id = letters;
  let n = 2;
  while (w.projects.some((p) => p.id === id)) id = letters + n++;
  return id;
}

export function nextId(p: Project) {
  return p.id + "-" + (Math.max(0, ...p.tasks.map((t) => Number(t.id.split("-")[1]))) + 1);
}

export function age(time: number, now = Date.now()) {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return "just now";
  const [n, unit] =
    minutes >= 1440
      ? [Math.floor(minutes / 1440), "day"]
      : minutes >= 60
        ? [Math.floor(minutes / 60), "hour"]
        : [minutes, "minute"];
  return n + " " + unit + (n === 1 ? "" : "s") + " ago";
}

export function sameNote(a: Note, b: Note) {
  return a.result === b.result && a.next === b.next && a.reference === b.reference;
}

export type Action =
  | { kind: "project"; id: string; name: string; goal: string }
  | { kind: "visit"; id: string }
  | { kind: "archiveProject"; id: string; archived: boolean }
  | { kind: "add"; project: string; details: Details }
  | { kind: "edit"; id: string; details: Details }
  | { kind: "move"; id: string; stage: Stage; index?: number }
  | { kind: "resume"; id: string }
  | { kind: "note"; id: string; note: Note; pause: boolean }
  | { kind: "draft"; id: string; draft?: Note }
  | { kind: "archive"; id: string; archived: boolean };

export function beginsFocus(task: Task, action: Action) {
  return (
    action.kind === "resume" ||
    (action.kind === "move" && eligible(action.stage) && !eligible(task.stage))
  );
}

// All actions produce a new workspace, so a cancelled switch or simulated
// write failure can leave the previous board and focus completely intact.
export function change(w: Workspace, action: Action, now = Date.now()): Workspace {
  const { projects } = w;
  if (action.kind === "visit") {
    const target = projects.find((p) => !p.archived && p.id === action.id);
    return target ? { ...w, projects: [target, ...projects.filter((p) => p !== target)] } : w;
  }
  if (action.kind === "project") {
    const name = action.name.trim();
    if (!name) return w;
    const { id } = action;
    const goal = action.goal.trim();
    const old = projects.find((p) => p.id === id);
    return {
      ...w,
      projects: old
        ? projects.map((p) => (p === old ? { ...p, name, goal } : p))
        : [{ id, name, goal, tasks: [] }, ...projects],
    };
  }
  if (action.kind === "archiveProject") {
    const target = projects.find((p) => p.id === action.id);
    if (!target) return w;
    const losingFocus = action.archived && target.tasks.some((t) => t.id === w.focus);
    const updated = {
      ...target,
      archived: action.archived,
      tasks: target.tasks.map((t) => (losingFocus && t.id === w.focus ? { ...t, paused: now } : t)),
    };
    return {
      focus: losingFocus ? undefined : w.focus,
      projects: [...projects.filter((p) => p !== target), updated],
    };
  }
  if (action.kind === "add") {
    const title = action.details.title.trim();
    if (!title) return w;
    return {
      ...w,
      projects: projects.map((p) =>
        p.id !== action.project || p.archived
          ? p
          : { ...p, tasks: [...p.tasks, { ...action.details, id: nextId(p), title, stage: "Backlog" }] },
      ),
    };
  }

  const task = findTask(w, action.id);
  if (!task) return w;
  let updated = { ...task };
  let focus = w.focus;
  switch (action.kind) {
    case "edit":
      if (!action.details.title.trim()) return w;
      updated = { ...updated, ...action.details, title: action.details.title.trim() };
      break;
    case "move":
      updated.stage = action.stage;
      break;
    case "resume":
      if (!eligible(task.stage)) return w;
      break;
    case "draft":
      updated.draft = action.draft;
      break;
    case "note": {
      const note = action.note;
      if (!sameNote(task.note ?? emptyNote, note)) {
        updated.note = Object.values(note).some((s) => s.trim()) ? { ...note, saved: now } : undefined;
      }
      updated.draft = undefined;
      if (action.pause) {
        updated.paused = now;
        if (focus === task.id) focus = undefined;
      }
      break;
    }
    case "archive":
      updated.archived = action.archived;
      if (!action.archived) updated.stage = "Backlog";
      break;
  }
  if (beginsFocus(task, action)) {
    updated.started = now;
    updated.paused = undefined;
    focus = task.id;
  }
  if (focus === task.id && (updated.archived || !eligible(updated.stage))) focus = undefined;

  return {
    focus,
    projects: projects.map((p) => {
      if (!p.tasks.includes(task)) {
        if (!focus || focus === w.focus || !p.tasks.some((t) => t.id === w.focus)) return p;
        return { ...p, tasks: p.tasks.map((t) => (t.id === w.focus ? { ...t, paused: now } : t)) };
      }
      const tasks = p.tasks.map((t) => {
        if (t === task) return updated;
        return focus && focus !== w.focus && t.id === w.focus ? { ...t, paused: now } : t;
      });
      // Positions count only the visible cards in the destination, excluding the moved card.
      if (action.kind === "move" || (action.kind === "archive" && !action.archived)) {
        tasks.splice(tasks.indexOf(updated), 1);
        const others = tasks.filter((t) => !t.archived && t.stage === updated.stage);
        const at = action.kind === "move" ? action.index : undefined;
        const before = at === undefined ? undefined : others[Math.max(0, at)];
        tasks.splice(before ? tasks.indexOf(before) : tasks.length, 0, updated);
      }
      return { ...p, tasks };
    }),
  };
}
