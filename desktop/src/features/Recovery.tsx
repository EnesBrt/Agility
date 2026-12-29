import { ArrowRight, ClockCounterClockwise } from "@phosphor-icons/react";
import type { Home, Preview, RecoveryCopy } from "../workspace/client";
import { Sheet, type DialogProps } from "./Dialog";

function timestamp(ms: number) {
  const date = new Date(ms);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}
    </time>
  );
}

export function RecoveryDialog({
  copies,
  preview,
  ...dialog
}: DialogProps & { copies: RecoveryCopy[]; preview: (id: string) => void }) {
  return (
    <Sheet {...dialog} title="Recovery history">
      <p>
        {copies.length
          ? "Agility saves a local copy before each restore. Choose a copy to check its contents before deciding."
          : "There are no recovery copies on this device. Use Restore backup to choose a file."}
      </p>
      {dialog.error}
      {dialog.busy && <p role="status">Checking the selected copy…</p>}
      <ol className="recovery-list">
        {copies.map((copy, index) => (
          <li key={copy.id}>
            <button disabled={dialog.busy} onClick={() => preview(copy.id)}>
              <ClockCounterClockwise />
              <span>
                {timestamp(copy.createdAt)}
                <small>
                  Copy {copies.length - index}
                  {index === 0 && " · Most recent"}
                </small>
              </span>
              <span>
                Preview <ArrowRight />
              </span>
            </button>
          </li>
        ))}
      </ol>
      <footer>
        <button className="secondary" disabled={dialog.busy} onClick={dialog.close}>
          Cancel
        </button>
      </footer>
    </Sheet>
  );
}

type Totals = Pick<
  Preview,
  | "projects"
  | "archivedProjects"
  | "tasks"
  | "archivedTasks"
  | "sprints"
  | "endedSprints"
  | "workSessions"
  | "reviews"
  | "reviewDrafts"
  | "versions"
  | "shipped"
  | "journalEntries"
  | "gitLinks"
  | "retrospectives"
  | "retrospectiveDrafts"
>;

function totals(home: Home): Totals {
  const projects = [...home.projects, ...home.archivedProjects];
  const counts = {
    projects: projects.length,
    archivedProjects: home.archivedProjects.length,
    tasks: 0,
    archivedTasks: 0,
    sprints: 0,
    endedSprints: 0,
    workSessions: 0,
    reviews: 0,
    reviewDrafts: 0,
    versions: 0,
    shipped: 0,
    journalEntries: 0,
    gitLinks: 0,
    retrospectives: 0,
    retrospectiveDrafts: 0,
  };
  for (const project of projects) {
    counts.versions += project.versions.length;
    counts.shipped += project.versions.filter((v) => v.release.shipment).length;
    counts.journalEntries += project.journal.length;
    counts.gitLinks += project.git.links.length;
    counts.retrospectives += project.retrospectives.length;
    counts.retrospectiveDrafts += project.retrospectives.filter((r) => r.completedAt === null).length;
    counts.tasks += project.tasks.length;
    counts.sprints += project.sprints.length;
    counts.endedSprints += project.sprints.filter((sprint) => sprint.endedAt !== null).length;
    for (const sprint of project.sprints) {
      counts.workSessions += sprint.sessions.length;
      if (sprint.assessment) {
        counts.reviews++;
        if (sprint.endedAt === null) counts.reviewDrafts++;
      }
    }
    for (const task of project.tasks) if (task.archived) counts.archivedTasks++;
  }
  return counts;
}

function SummaryRow({ label, data }: { label: string; data: Totals }) {
  const drafts = data.reviewDrafts + (data.reviewDrafts === 1 ? " draft" : " drafts");
  return (
    <tr>
      <th scope="row">{label}</th>
      <td aria-label={data.projects + " total, " + data.archivedProjects + " archived"}>
        {data.projects}
        <small>{data.archivedProjects} archived</small>
      </td>
      <td aria-label={data.tasks + " total, " + data.archivedTasks + " archived"}>
        {data.tasks}
        <small>{data.archivedTasks} archived</small>
      </td>
      <td aria-label={data.sprints + " total, " + data.endedSprints + " ended"}>
        {data.sprints}
        <small>{data.endedSprints} ended</small>
      </td>
      <td>{data.workSessions}</td>
      <td aria-label={data.reviews + " total, " + drafts}>
        {data.reviews}
        <small>{drafts}</small>
      </td>
    </tr>
  );
}

function hasHistory(data: Totals) {
  return data.versions + data.journalEntries + data.gitLinks + data.retrospectives > 0;
}

function HistoryRow({ label, data }: { label: string; data: Totals }) {
  const drafts = data.retrospectiveDrafts + (data.retrospectiveDrafts === 1 ? " draft" : " drafts");
  return (
    <tr>
      <th scope="row">{label}</th>
      <td aria-label={data.versions + " total, " + data.shipped + " shipped"}>
        {data.versions}
        <small>{data.shipped} shipped</small>
      </td>
      <td>{data.journalEntries}</td>
      <td>{data.gitLinks}</td>
      <td aria-label={data.retrospectives + " total, " + drafts}>
        {data.retrospectives}
        <small>{drafts}</small>
      </td>
    </tr>
  );
}

export function RestoreDialog({
  preview,
  current,
  restore,
  back,
  ...dialog
}: DialogProps & {
  preview: Preview;
  current?: Home;
  restore: () => void;
  back?: () => void;
}) {
  const existing = current && totals(current);
  const reconnect =
    preview.gitLinks > 0 ||
    (current && [...current.projects, ...current.archivedProjects].some((p) => p.git.connected));
  return (
    <Sheet {...dialog} title={current ? "Replace workspace?" : "Recover workspace?"}>
      <p>
        Backup from <strong>{timestamp(preview.capturedAt)}</strong>
      </p>
      {preview.firstProject && (
        <p className="backup-project">
          Includes <strong>{preview.firstProject}</strong>
        </p>
      )}
      <table className="summary" aria-label="Workspace comparison">
        <thead>
          <tr>
            <th scope="col">Workspace</th>
            <th scope="col">Projects</th>
            <th scope="col">Tasks</th>
            <th scope="col">Sprints</th>
            <th scope="col">Sessions</th>
            <th scope="col">Reviews</th>
          </tr>
        </thead>
        <tbody>
          {existing && <SummaryRow label="Current" data={existing} />}
          <SummaryRow label="Backup" data={preview} />
        </tbody>
      </table>
      {(hasHistory(preview) || (existing && hasHistory(existing))) && (
        <details className="backup-history">
          <summary>Compare versions, journal entries, Git links and retrospectives</summary>
          <table className="summary" aria-label="Project history comparison">
            <thead>
              <tr>
                <th scope="col">Workspace</th>
                <th scope="col">Versions</th>
                <th scope="col">Manual entries</th>
                <th scope="col">Git links</th>
                <th scope="col">Retrospectives</th>
              </tr>
            </thead>
            <tbody>
              {existing && <HistoryRow label="Current" data={existing} />}
              <HistoryRow label="Backup" data={preview} />
            </tbody>
          </table>
        </details>
      )}
      {current && preview.projects === 0 && (
        <p>
          <strong>This backup is empty. Restoring it will remove all current projects.</strong>
        </p>
      )}
      <p>
        {current
          ? "Agility will replace the whole workspace and keep a recovery copy in Settings. Your appearance stays the same."
          : "Agility will use this backup to recreate the missing workspace on this computer."}
      </p>
      {reconnect && <p>Restoring disconnects local Git folders. Reconnect them in Journal → Git.</p>}
      {dialog.error}
      <footer>
        {back && (
          <button className="text-action" disabled={dialog.busy} onClick={back}>
            Back to copies
          </button>
        )}
        <button autoFocus className="secondary" disabled={dialog.busy} onClick={dialog.close}>
          Cancel
        </button>
        <button className="primary" disabled={dialog.busy} onClick={restore}>
          {dialog.busy ? "Working…" : current ? "Replace workspace" : "Recover workspace"}
        </button>
      </footer>
    </Sheet>
  );
}
