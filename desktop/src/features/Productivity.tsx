import { useEffect, useRef, useState } from "react";
import { Lightning } from "@phosphor-icons/react";
import { Sheet, type DialogProps } from "./Dialog";
import { defaultName } from "../workspace/view";
import type { Project } from "../workspace/client";

const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
export const captureHint = "Quick capture (" + modifier + " N)";

export function QuickCapture({
  projects,
  initial,
  save,
  changed,
  ...dialog
}: DialogProps & {
  projects: Project[];
  initial: string;
  save: (id: string, title: string) => void;
  changed: () => void;
}) {
  const [projectId, setProjectId] = useState(initial);
  const destination = projects.find((p) => p.id === projectId);
  const backlog = destination ? defaultName(destination, "backlog") : "Backlog";
  const [title, setTitle] = useState("");
  const [invalid, setInvalid] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // A nested modal can receive focus after React's input autofocus.
    const frame = requestAnimationFrame(() => {
      const input = titleInput.current;
      if (input && input.closest('[role="dialog"]') === document.activeElement) input.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <Sheet title="Quick capture" {...dialog}>
      <form
        className="quick-capture"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim()) {
            setInvalid(true);
            event.currentTarget.querySelector("input")?.focus();
            return;
          }
          save(projectId, title.trim());
        }}
      >
        <label>
          Title
          <input
            autoFocus
            ref={titleInput}
            value={title}
            placeholder="What do you want to remember?"
            aria-invalid={invalid}
            aria-describedby={invalid ? "capture-error" : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              setInvalid(false);
              changed();
            }}
            disabled={dialog.busy}
          />
        </label>
        {invalid && (
          <p role="alert" id="capture-error">
            Enter a task title.
          </p>
        )}
        {projects.length === 1 ? (
          <p className="hint">
            {projects[0]?.name} · {backlog}
          </p>
        ) : (
          <label>
            Project
            <select
              value={projectId}
              onChange={(event) => {
                setProjectId(event.target.value);
                changed();
              }}
              disabled={dialog.busy}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="hint">Press Enter to add an idea and return to your work.</p>
        {dialog.error}
        <footer>
          <button className="subtle" type="button" onClick={dialog.close} disabled={dialog.busy}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={dialog.busy}>
            <Lightning aria-hidden />
            Add to {backlog}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

export const pageKeys = [
  "Home",
  "Projects",
  "Backlog",
  "Board",
  "Sprint",
  "Search",
  "Roadmap",
  "Journal",
  "Insights",
] as const;

export function Shortcuts(dialog: DialogProps) {
  const groups = [
    [
      "Workspace",
      [
        ["Quick capture", modifier, "N"],
        ["Search tasks", modifier, "K"],
        ["Create a project", modifier, "Shift", "N"],
        ["Open Settings", modifier, ","],
        ["Keyboard shortcuts", "?"],
      ],
    ],
    [
      "In the sidebar",
      [
        ["Move focus", "↑ / ↓"],
        ["First or last", "Home / End"],
        ["Open page", "Enter"],
      ],
    ],
    ["Go to", pageKeys.map((page, index) => [page, modifier, String(index + 1)])],
    [
      "On a card or row",
      [
        ["Open task", "Enter"],
        ["Move task", "M"],
        ["Reorder cards", modifier === "⌘" ? "Option" : "Alt", "↑ / ↓"],
        ["Change column", modifier === "⌘" ? "Option" : "Alt", "← / →"],
      ],
    ],
  ] as const;
  return (
    <Sheet title="Keyboard shortcuts" {...dialog}>
      <div className="shortcut-list">
        {groups.map(([group, rows]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {rows.map(([name, ...keys]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
