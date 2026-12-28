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
  Plus,
  PlusSquare,
  Stack,
} from "@phosphor-icons/react";
import type { Project } from "../workspace/client";

const pages = {
  Home: House,
  Projects: FolderSimple,
  Backlog: Stack,
  Board: Kanban,
  Sprint: Flag,
  Settings: GearSix,
};
export type Page = keyof typeof pages;

export function Navigation({ page, go, busy }: { page: Page; go: (target: Page) => void; busy: boolean }) {
  return (
    <nav className="rail" aria-label="Workspace" inert={busy}>
      <img className="mark" src="/sapphire-bird.png" alt="Agility" draggable={false} />
      {(Object.keys(pages) as Page[]).map((name) => {
        const Icon = pages[name];
        return (
          <button
            key={name}
            aria-current={page === name ? "page" : undefined}
            aria-keyshortcuts={name === "Settings" ? "Meta+, Control+," : undefined}
            onClick={() => go(name)}
          >
            <Icon aria-hidden />
            {name}
          </button>
        );
      })}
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
  create: () => void;
  open: (project: Project) => void;
  add: () => void;
}) {
  const show = project && page !== "Projects" && page !== "Settings";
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
            <CaretDown />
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
      <small role="status" className={show && !notice ? "save-state" : "save-state full"}>
        {!busy && !failed && <CheckCircle weight="fill" aria-hidden />}
        {busy ? "Working…" : failed ? "Check workspace" : notice || "Saved locally"}
      </small>
      {show && (
        <button className="add-task" disabled={busy} aria-keyshortcuts="Meta+N Control+N" onClick={add}>
          <PlusSquare />
          New task
        </button>
      )}
    </header>
  );
}
