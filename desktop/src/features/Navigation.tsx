import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import {
  CaretDown,
  Check,
  CheckCircle,
  Flag,
  FolderSimple,
  GearSix,
  House,
  Kanban,
  Keyboard,
  Lightning,
  Plus,
  PlusSquare,
  MagnifyingGlass,
  MapTrifold,
  Notebook,
  ChartBar,
  Stack,
} from "@phosphor-icons/react";
import { captureHint, pageKeys } from "./Productivity";
import type { Project } from "../workspace/client";

const pages = {
  Home: House,
  Projects: FolderSimple,
  Backlog: Stack,
  Board: Kanban,
  Sprint: Flag,
  Search: MagnifyingGlass,
  Roadmap: MapTrifold,
  Journal: Notebook,
  Insights: ChartBar,
  Settings: GearSix,
};
export type Page = keyof typeof pages;

export function Navigation({
  page,
  go,
  busy,
  shortcuts,
}: {
  page: Page;
  go: (target: Page) => void;
  busy: boolean;
  shortcuts: () => void;
}) {
  return (
    <nav
      className="rail"
      aria-label="Workspace"
      inert={busy}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented)
          return;
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = buttons.findIndex((button) => button === event.target);
        if (index < 0) return;
        let next: number;
        switch (event.key) {
          case "Home":
            next = 0;
            break;
          case "End":
            next = buttons.length - 1;
            break;
          case "ArrowUp":
            next = (index + buttons.length - 1) % buttons.length;
            break;
          case "ArrowDown":
            next = (index + 1) % buttons.length;
            break;
          default:
            return;
        }
        event.preventDefault();
        buttons[next]?.focus();
      }}
    >
      <img className="mark" src="/sapphire-bird.png" alt="Agility" draggable={false} />
      {[...pageKeys, "Settings" as const].map((name, index) => {
        const Icon = pages[name];
        return (
          <button
            key={name}
            aria-current={page === name ? "page" : undefined}
            aria-keyshortcuts={
              name === "Settings"
                ? "Meta+, Control+,"
                : name === "Search"
                  ? "Meta+K Control+K Meta+6 Control+6"
                  : "Meta+" + (index + 1) + " Control+" + (index + 1)
            }
            onClick={() => go(name)}
          >
            <Icon aria-hidden />
            {name}
          </button>
        );
      })}
      <button
        onClick={shortcuts}
        aria-label="Keyboard shortcuts"
        aria-keyshortcuts="F1 Shift+/"
        title="Keyboard shortcuts (?)"
      >
        <Keyboard aria-hidden />
        Shortcuts
      </button>
    </nav>
  );
}

export function Toolbar({
  page,
  project,
  projects,
  busy,
  failed,
  notice,
  capture,
  create,
  open,
  add,
}: {
  page: Page;
  project?: Project;
  projects: Project[];
  busy: boolean;
  failed: boolean;
  notice: string;
  capture: () => void;
  create: () => void;
  open: (project: Project) => void;
  add: () => void;
}) {
  const show = project && page !== "Projects" && page !== "Settings" && page !== "Search";
  return (
    <header className="topbar">
      {show ? (
        <DialogTrigger>
          <Button
            className="project-trigger"
            aria-label={"Switch project, current project " + project.name}
            isDisabled={busy}
          >
            <strong>{project.name}</strong>
            <CaretDown aria-hidden />
          </Button>
          <Popover className="popover" placement="bottom start">
            <Dialog aria-label="Switch project">
              {({ close }) => (
                <>
                  {projects.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        close();
                        open(item);
                      }}
                    >
                      <span>{item.name}</span>
                      {project.id === item.id && <Check />}
                    </button>
                  ))}
                  <button
                    className="text-action"
                    onClick={() => {
                      close();
                      create();
                    }}
                  >
                    <Plus />
                    New project
                  </button>
                </>
              )}
            </Dialog>
          </Popover>
        </DialogTrigger>
      ) : (
        <strong>Agility</strong>
      )}
      <span className="section-name">{page}</span>
      <small role="status" aria-atomic="true" className={show && !notice ? "save-state" : "save-state full"}>
        {!busy && !failed && <CheckCircle weight="fill" aria-hidden />}
        {busy ? "Working…" : failed ? "Check workspace" : notice || "Saved locally"}
      </small>
      {project && (
        <div className="top-actions">
          <button
            className="icon capture-action"
            disabled={busy}
            aria-label="Quick capture"
            title={captureHint}
            aria-keyshortcuts="Meta+N Control+N"
            onClick={capture}
          >
            <Lightning aria-hidden />
          </button>
          {show && (
            <button className="add-task" disabled={busy} onClick={add}>
              <PlusSquare />
              New task
            </button>
          )}
        </div>
      )}
    </header>
  );
}
