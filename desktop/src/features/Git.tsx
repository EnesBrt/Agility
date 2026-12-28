import { useEffect, useState } from "react";
import { ArrowClockwise, GitBranch, GitCommit as CommitIcon, LinkSimple, X } from "@phosphor-icons/react";
import { messageFor, workspace, type Task, type Project } from "../workspace/client";
import { taskLinks, relevantCommits, type RepositoryView, type GitLink } from "../workspace/git";

export type GitControls = {
  choose: (disconnect: boolean) => void;
  link: (item: GitLink, linked: boolean) => void;
};

function useRepository(project: Project, branch: string | null, taskId: string | null) {
  const [refresh, update] = useState(0);
  const [result, setResult] = useState<{ view?: RepositoryView; error?: string }>({});
  useEffect(() => {
    if (!project.git.connected) return;
    let active = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      void workspace.readRepository(project.id, branch, taskId).then(
        (view) => {
          if (active && current === generation) setResult({ view });
        },
        (reason) => {
          if (active && current === generation) setResult({ error: messageFor(reason) });
        },
      );
    };
    setResult({});
    load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, [project.git, project.id, branch, taskId, refresh]);
  return { ...(project.git.connected ? result : {}), reload: () => update((n) => n + 1) };
}

function Reference({ link }: { link: GitLink }) {
  return (
    <span className="git-ref" title={link.reference}>
      {link.kind === "branch" ? (
        <>
          <GitBranch aria-hidden />
          {link.reference}
        </>
      ) : (
        <>
          <CommitIcon aria-hidden />
          <code>{link.reference.slice(0, 12)}</code>
        </>
      )}
    </span>
  );
}
export function TaskGitLinks({ project, task }: { project: Project; task: Task }) {
  const links = taskLinks(project, task);
  if (!links.length) return null;
  return (
    <section className="task-git">
      <strong>Git links</strong>
      <div className="row-actions">
        {links.map((l) => (
          <Reference key={l.kind + l.reference} link={l} />
        ))}
      </div>
      <small>Manage in Journal → Git</small>
    </section>
  );
}

export function RecentGit({ project, task }: { project: Project; task?: Task }) {
  const { view, error } = useRepository(project, null, task?.id ?? null);
  const recent = view ? relevantCommits(project, task, view) : [];
  if (!error && !recent.length) return null;
  return (
    <section className="recent-git">
      <h3>
        <GitBranch aria-hidden />
        {task ? "Changes for " + task.code : "Recent changes"}
        {view?.branch && <small>{view.branch}</small>}
      </h3>
      {error ? (
        <p className="tool-muted">Git history unavailable. Reconnect or disconnect in Journal → Git.</p>
      ) : (
        recent.map((c) => (
          <p key={c.id}>
            <code title={c.id}>{c.id.slice(0, 9)}</code> {c.subject}{" "}
            <small>{new Date(c.at).toLocaleDateString()}</small>
          </p>
        ))
      )}
    </section>
  );
}

export function GitPanel({ project, choose, link }: GitControls & { project: Project }) {
  const [branch, setBranch] = useState<string | null>(null);
  const [selected, setSelected] = useState(project.resumeId ?? "");
  const [query, setQuery] = useState("");
  const { view, error, reload } = useRepository(project, branch, null);
  const connected = project.git.connected;
  const task = project.tasks.find((t) => t.id === selected);
  const links = task ? taskLinks(project, task) : [];
  const has = (kind: GitLink["kind"], ref: string) =>
    links.some((l) => l.kind === kind && l.reference === ref);
  function toggle(kind: GitLink["kind"], ref: string) {
    if (task) link({ taskId: task.id, kind, reference: ref }, !has(kind, ref));
  }
  const commits =
    view?.commits.filter((c) =>
      (c.id + " " + c.subject).toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  return (
    <section className="git-panel">
      <div className="tool-line">
        <h2>Local repository</h2>
        <div className="row-actions">
          {connected && (
            <button
              className="text-action"
              onClick={() => {
                setBranch(null);
                reload();
              }}
            >
              <ArrowClockwise />
              Refresh
            </button>
          )}
          <button
            className={connected ? "secondary" : "primary"}
            onClick={() => {
              setBranch(null);
              choose(false);
            }}
          >
            {connected ? "Change folder" : "Connect repository"}
          </button>
          {connected && (
            <button className="subtle" onClick={() => choose(true)}>
              Disconnect
            </button>
          )}
        </div>
      </div>
      <p className="tool-muted">
        Reads local branches and commit history only. The folder path stays on this device. Selected branch
        names and commit IDs travel with your tasks.
      </p>
      {connected &&
        (error ? (
          <p role="status" className="git-message">
            {error} You can keep working offline.
          </p>
        ) : view ? (
          <p className="git-path">
            <strong>{view.current ?? (view.commits.length ? "Detached HEAD" : "No current branch")}</strong> ·{" "}
            {view.folder}
          </p>
        ) : (
          <p role="status">Reading Git history…</p>
        ))}
      {(connected || !!project.git.links.length) && (
        <>
          <div className="git-selectors">
            <label>
              Task
              <select value={task?.id ?? ""} onChange={(e) => setSelected(e.target.value)}>
                <option value="">Select a task to link</option>
                {project.tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} · {t.title}
                    {t.archived && " (archived)"}
                  </option>
                ))}
              </select>
            </label>
            {view && !!view.branches.length && (
              <label>
                Browse branch
                <select
                  value={branch ?? ""}
                  onChange={(e) => {
                    setBranch(e.target.value || null);
                    setQuery("");
                  }}
                >
                  <option value="">Current · {view.current ?? "Detached HEAD"}</option>
                  {view.branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {task && (
            <div className="git-linked">
              <strong>Linked to {task.code}</strong>
              {!links.length && <small>No links yet</small>}
              {links.map((item) => (
                <div className="git-item" key={item.kind + item.reference}>
                  <Reference link={item} />
                  <button
                    className="icon"
                    aria-label={"Unlink " + item.reference + " from " + task.code}
                    onClick={() => link(item, false)}
                  >
                    <X />
                  </button>
                </div>
              ))}
              {view?.branch && !has("branch", view.branch) && (
                <button className="text-action" onClick={() => toggle("branch", view.branch!)}>
                  <LinkSimple />
                  Link branch {view.branch}
                </button>
              )}
            </div>
          )}
          {view && (
            <>
              <div className="tool-line git-history">
                <h3>Recent commits</h3>
                <input
                  type="search"
                  aria-label="Search recent commits"
                  placeholder="Find by message or ID"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {!commits.length ? (
                <p className="tool-muted">
                  {query ? "No matching commits." : "No commits on this branch yet."}
                </p>
              ) : (
                <ol className="git-commits">
                  {commits.map((c) => (
                    <li key={c.id} className="tool-line">
                      <div>
                        <small>
                          <code title={c.id}>{c.id.slice(0, 12)}</code> ·{" "}
                          {new Date(c.at).toLocaleDateString()}
                        </small>
                        <p>{c.subject || "Untitled commit"}</p>
                      </div>
                      {task && (
                        <button
                          className="text-action"
                          aria-label={
                            (has("commit", c.id) ? "Unlink commit " : "Link commit ") + c.id.slice(0, 12)
                          }
                          onClick={() => toggle("commit", c.id)}
                        >
                          <LinkSimple />
                          {has("commit", c.id) ? "Unlink" : "Link"}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {view.commits.length === 60 && <small>Showing the latest 60 commits from this branch.</small>}
            </>
          )}
        </>
      )}
    </section>
  );
}
