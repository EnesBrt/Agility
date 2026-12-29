import { TaskPages } from "./TaskPages";
import { useState } from "react";
import { Plus, X } from "@phosphor-icons/react";
import type { Project, Task } from "../workspace/client";
import type { Milestone, ProductVersion, VersionTask } from "../workspace/roadmap";
import { columnName, label } from "../workspace/view";
import { Sheet } from "./Dialog";
import { ToolFooter, type ToolDialogProps } from "./ProjectTools";

type Props = ToolDialogProps & { project: Project; version?: ProductVersion };

export function VersionDialog({
  project,
  version,
  selected,
  ...dialog
}: Props & { selected: (id: string) => void }) {
  const [name, setName] = useState(version?.name ?? "");
  const [target, setTarget] = useState(version?.target ?? "");
  const [goals, setGoals] = useState(version?.goals.join("\n") ?? "");
  const [milestones, setMilestones] = useState<Milestone[]>(version?.milestones ?? []);
  const [scope, setScope] = useState<VersionTask[]>(version?.scope ?? []);
  const [query, setQuery] = useState("");
  const assigned = new Set(
    project.versions.filter((v) => v.id !== version?.id).flatMap((v) => v.scope.map((item) => item.taskId)),
  );
  const required = new Map(scope.map((s) => [s.taskId, s.required]));
  const visible = project.tasks.filter(
    (t) =>
      !assigned.has(t.id) &&
      (!t.archived || version?.scope.some((s) => s.taskId === t.id)) &&
      (t.code + " " + t.title + " " + t.labels.join(" ")).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const lines = goals
    .split("\n")
    .map((g) => g.trim())
    .filter(Boolean);
  const names = milestones.map((m) => m.name.trim().toLowerCase()).filter(Boolean);
  const duplicate =
    new Set(lines.map((g) => g.toLowerCase())).size !== lines.length || new Set(names).size !== names.length;
  const taken = project.versions.some(
    (v) => v.id !== version?.id && v.name.toLowerCase() === name.trim().toLowerCase(),
  );
  function update(index: number, patch: Partial<Milestone>) {
    setMilestones(milestones.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  }
  return (
    <Sheet {...dialog} title={version ? "Edit version" : "New version"}>
      <form
        className="version-form"
        onChange={dialog.changed}
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || duplicate || taken) return;
          const plan = {
            name: name.trim(),
            target: target || null,
            goals: lines,
            milestones: milestones.map((m) => ({ ...m, name: m.name.trim() })).filter((m) => m.name),
            scope,
          };
          dialog.save(
            { type: "roadmap", projectId: project.id, action: { type: "save", id: version?.id, plan } },
            version ? "Version updated." : "Version created.",
            (home) => {
              const saved = home.projects
                .find((p) => p.id === project.id)
                ?.versions.find((v) => v.name === plan.name);
              if (saved) selected(saved.id);
            },
          );
        }}
      >
        <fieldset disabled={dialog.busy} className="tool-fields">
          <div className="version-fields">
            <label>
              Version name
              <input
                autoFocus
                required
                placeholder="e.g. 1.0 Beta"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Target date{" "}
              <input
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </label>
          </div>
          {taken && <p role="alert">This project already has a version with that name.</p>}
          <label>
            Goals{" "}
            <textarea
              rows={2}
              value={goals}
              placeholder="One goal per line"
              onChange={(e) => setGoals(e.target.value)}
            />
          </label>
          <div className="tool-line">
            <strong>Milestones</strong>
            <button
              type="button"
              className="text-action"
              onClick={() => {
                dialog.changed();
                setMilestones([...milestones, { name: "", done: false }]);
              }}
            >
              <Plus />
              Add milestone
            </button>
          </div>
          {milestones.map((m, i) => (
            <div key={i} className="milestone-line">
              <input
                type="checkbox"
                aria-label={"Complete milestone " + (i + 1)}
                checked={m.done}
                onChange={(e) => update(i, { done: e.target.checked })}
              />
              <input
                autoFocus={!m.name}
                aria-label={"Milestone " + (i + 1)}
                value={m.name}
                placeholder="e.g. Test on all platforms"
                onChange={(e) => update(i, { name: e.target.value })}
              />
              <button
                type="button"
                className="icon"
                aria-label={"Remove milestone " + (i + 1)}
                onClick={() => {
                  dialog.changed();
                  setMilestones(milestones.filter((_, j) => j !== i));
                }}
              >
                <X />
              </button>
            </div>
          ))}
          {duplicate && <p role="alert">Give each milestone and each goal a distinct name.</p>}
          <label>
            Version scope · {scope.length} selected
            <input
              type="search"
              placeholder="Find tasks by code, title or label"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <p className="hint">
            Each task belongs to one planned version. Move scheduled work from its current version.
          </p>
          <div className="scope-picker">
            <TaskPages name="Version" tasks={visible} key={query}>
              {(t) => (
                <div key={t.id} className="scope-choice">
                  <label className="tool-check">
                    <input
                      type="checkbox"
                      aria-label={"Include " + t.code}
                      checked={required.has(t.id)}
                      onChange={(e) =>
                        setScope(
                          e.target.checked
                            ? [...scope, { taskId: t.id, required: true }]
                            : scope.filter((s) => s.taskId !== t.id),
                        )
                      }
                    />
                    <span>
                      <small>
                        {t.code} · {t.archived ? "Archived" : columnName(project, t)} · {label(t.priority)}{" "}
                        priority
                      </small>
                      {t.title}
                    </span>
                  </label>
                  {required.has(t.id) && (
                    <label className="tool-check">
                      <input
                        type="checkbox"
                        aria-label={"Require " + t.code}
                        checked={required.get(t.id)}
                        onChange={(e) =>
                          setScope(
                            scope.map((s) => (s.taskId === t.id ? { ...s, required: e.target.checked } : s)),
                          )
                        }
                      />
                      Required
                    </label>
                  )}
                </div>
              )}
            </TaskPages>
            {!visible.length && (
              <p className="hint">
                {query ? "No matching tasks." : "No unscheduled tasks. You can add work later."}
              </p>
            )}
          </div>
        </fieldset>
        <ToolFooter
          dialog={dialog}
          label={version ? "Save version" : "Create version"}
          disabled={!name.trim() || duplicate || taken}
        />
      </form>
    </Sheet>
  );
}

export function MoveVersionTask({
  project,
  version,
  task,
  ...dialog
}: Props & { version: ProductVersion; task: Task }) {
  const others = project.versions.filter((v) => v.id !== version.id && !v.release.shipment);
  const [destination, setDestination] = useState(others[0]?.id ?? "");
  return (
    <Sheet {...dialog} title="Move to version">
      <form
        className="move-version"
        onChange={dialog.changed}
        onSubmit={(e) => {
          e.preventDefault();
          const name = others.find((v) => v.id === destination)?.name;
          dialog.save(
            {
              type: "roadmap",
              projectId: project.id,
              action: { type: "move", id: version.id, taskId: task.id, destination: destination || null },
            },
            name ? task.code + " moved to " + name + "." : task.code + " removed from this version.",
          );
        }}
      >
        <p>
          <strong>
            {task.code} · {task.title}
          </strong>
        </p>
        <label>
          Move from {version.name} to
          <select
            autoFocus
            disabled={dialog.busy}
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          >
            {others.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
            <option value="">No version</option>
          </select>
        </label>
        <p className="hint">The task keeps its board position and sprint history.</p>
        <ToolFooter dialog={dialog} label={destination ? "Move task" : "Remove from version"} />
      </form>
    </Sheet>
  );
}

export function RemoveVersion({ project, version, ...dialog }: Props & { version: ProductVersion }) {
  return (
    <Sheet {...dialog} title="Remove version?">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dialog.save(
            { type: "roadmap", projectId: project.id, action: { type: "remove", id: version.id } },
            "Version removed. All tasks kept.",
          );
        }}
      >
        <p>
          Delete the plan for <strong>{version.name}</strong>, including its goals and milestones? Its tasks
          stay in the project with their sprint history.
        </p>
        <ToolFooter dialog={dialog} label="Remove version" />
      </form>
    </Sheet>
  );
}
