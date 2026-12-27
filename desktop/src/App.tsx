import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle, FolderSimple, GearSix, House, WarningCircle, X } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { ProjectDialog, RestoreDialog } from "./features/Dialog";
import { ProjectHome, Projects, Settings, Welcome } from "./features/Pages";
import {
  messageFor,
  workspace,
  type Change,
  type Home,
  type Preview,
  type Project,
  type ProjectInput,
} from "./workspace/client";

const pages = [
  ["Home", House],
  ["Projects", FolderSimple],
  ["Settings", GearSix],
] as const;
type Page = (typeof pages)[number][0];
type Panel = { type: "project"; project?: Project } | { type: "restore"; preview: Preview };

export function App() {
  const [home, setHome] = useState<Home>();
  const [missing, setMissing] = useState(false);
  const [page, setPage] = useState<Page>("Home");
  const [panel, setPanel] = useState<Panel>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>();
  const working = useRef(false);
  const retry = useRef<{ key: string; request: Change } | undefined>(undefined);
  const content = useRef<HTMLElement>(null);

  // A native file picker can outlive a render. Guard against a second request
  // synchronously as well as disabling interaction while the first is pending.
  const perform = useCallback(async (action: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      await action();
    } catch (reason) {
      setError(reason ?? "unavailable");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);

  const load = useCallback(
    () =>
      perform(async () => {
        try {
          setHome(await workspace.load());
          setMissing(false);
        } catch (reason) {
          setMissing(reason === "missingWorkspace");
          throw reason;
        }
        setPanel(undefined);
        retry.current = undefined;
      }),
    [perform],
  );

  useEffect(() => {
    if (isTauri()) void load();
  }, [load]);
  useEffect(() => {
    document.documentElement.dataset.theme = home?.appearance ?? "system";
  }, [home?.appearance]);

  function navigate(target: Page) {
    setPage(target);
    setNotice("");
    setError(undefined);
    content.current?.focus();
  }

  function edit(project?: Project) {
    setPanel({ type: "project", project });
    setNotice("");
    setError(undefined);
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !home ||
        working.current ||
        panel ||
        event.altKey ||
        event.shiftKey ||
        !(event.ctrlKey || event.metaKey)
      )
        return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        edit();
      } else if (event.key === "," || event.code === "Comma") {
        event.preventDefault();
        navigate("Settings");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [home, panel]);

  const errorView = error !== undefined && (
    <div className="alert" role="alert">
      <WarningCircle />
      <span>{messageFor(error)}</span>
      {error === "staleWorkspace" && <button onClick={() => void load()}>Reload</button>}
    </div>
  );

  const dialog = { busy, error: errorView, close };
  const restoreDialog = panel?.type === "restore" && (
    <RestoreDialog
      {...dialog}
      preview={panel.preview}
      current={home?.projects.length ?? null}
      restore={() =>
        void perform(async () => {
          setHome(await workspace.restore(panel.preview.token));
          setMissing(false);
          setPanel(undefined);
          setPage("Home");
          setNotice(
            home
              ? "Workspace restored. The previous workspace is available in Settings."
              : "Workspace recovered.",
          );
        })
      }
    />
  );

  if (!home) {
    return (
      <main className="welcome startup" aria-busy={busy}>
        <img src="/sapphire-bird.png" alt="" />
        {!isTauri() ? (
          <>
            <h1>Open Agility on your desktop</h1>
            <p>Your workspace is available in the desktop app.</p>
          </>
        ) : missing ? (
          <>
            <h1>Your workspace file is missing</h1>
            <p>Put the original file back and try again, or restore a verified backup.</p>
            {!panel && error !== "missingWorkspace" && errorView}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => restore()}>
                Restore backup
              </button>
              <button className="secondary" disabled={busy} onClick={() => void load()}>
                Try again
              </button>
            </div>
            {restoreDialog}
          </>
        ) : error !== undefined ? (
          <>
            <h1>Couldn’t open your workspace</h1>
            {errorView}
            <button className="primary" disabled={busy} onClick={() => void load()}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Opening Agility…</p>
        )}
      </main>
    );
  }

  const current = home;

  function change(payload: unknown): Change {
    const key = JSON.stringify([current.version, payload]);
    if (retry.current?.key !== key) {
      retry.current = { key, request: { version: current.version, operationId: crypto.randomUUID() } };
    }
    return retry.current.request;
  }

  function save(input: ProjectInput) {
    void perform(async () => {
      setHome(await workspace.save(change(input), input));
      retry.current = undefined;
      setPanel(undefined);
      if (!input.id) setPage("Home");
      setNotice(input.id ? "Project updated." : "Project created.");
    });
  }

  function open(project: Project) {
    void perform(async () => {
      setHome(await workspace.open(change(project.id), project.id));
      retry.current = undefined;
      navigate("Home");
    });
  }

  function restore(recovery = false) {
    void perform(async () => {
      const preview = await workspace.preview(recovery);
      if (preview) setPanel({ type: "restore", preview });
    });
  }

  function close() {
    if (working.current) return;
    if (panel?.type === "restore") {
      void perform(async () => {
        await workspace.cancel(panel.preview.token);
        setPanel(undefined);
      });
    } else {
      setPanel(undefined);
      setError(undefined);
    }
  }

  const projectProps = { projects: home.projects, create: () => edit(), edit, open };
  return (
    <div className="workspace">
      <nav className="rail" aria-label="Workspace" inert={busy}>
        <img className="mark" src="/sapphire-bird.png" alt="" draggable={false} />
        {pages.map(([label, Icon]) => (
          <button
            key={label}
            aria-current={page === label ? "page" : undefined}
            aria-keyshortcuts={label === "Settings" ? "Meta+, Control+," : undefined}
            onClick={() => navigate(label)}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <main ref={content} tabIndex={-1} aria-busy={busy}>
        <header className="topbar">
          <strong>Agility</strong>
          <span>{page}</span>
          <small role="status">
            {!busy && error === undefined && <CheckCircle weight="fill" />}
            {busy ? "Working…" : error !== undefined ? "Check workspace" : "Saved locally"}
          </small>
        </header>
        {!panel && errorView}
        {notice && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button className="icon" onClick={() => setNotice("")} aria-label="Dismiss">
              <X />
            </button>
          </div>
        )}
        <div className="content" inert={busy && !panel}>
          {page === "Home" &&
            (home.projects.length === 0 ? (
              <Welcome create={projectProps.create} restore={() => restore()} />
            ) : (
              <ProjectHome {...projectProps} showAll={() => navigate("Projects")} />
            ))}
          {page === "Projects" && <Projects {...projectProps} />}
          {page === "Settings" && (
            <Settings
              home={home}
              restore={restore}
              appearance={(value) => void perform(async () => setHome(await workspace.appearance(value)))}
              backup={() =>
                void perform(async () => {
                  const path = await workspace.backup();
                  if (path) setNotice(`Backup saved to ${path}`);
                })
              }
            />
          )}
        </div>
      </main>
      {panel?.type === "project" && <ProjectDialog {...dialog} project={panel.project} save={save} />}
      {restoreDialog}
    </div>
  );
}
