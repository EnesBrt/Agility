import { useRef, useState } from "react";
import { CheckCircle, Copy, Plus, X } from "@phosphor-icons/react";
import type { Project } from "../workspace/client";
import { formatDay, versionRows, type ProductVersion } from "../workspace/roadmap";
import { changelog, completedChanges, type ReleaseCheck } from "../workspace/releases";
import { localDay } from "../workspace/sprints";
import { Sheet } from "./Dialog";
import type { ToolDialogProps } from "./ProjectTools";

function Changelog({ markdown }: { markdown: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setResult("Copied");
    } catch {
      area.current?.focus();
      area.current?.select();
      setResult("Selected. Press Command+C or Ctrl+C to copy.");
    }
  }
  return (
    <div className="release-log">
      <div className="tool-line">
        <strong>Markdown changelog</strong>
        <button className="text-action" type="button" onClick={() => void copy()}>
          <Copy />
          Copy changelog
        </button>
      </div>
      <textarea
        ref={area}
        readOnly
        rows={Math.min(14, Math.max(5, markdown.split("\n").length))}
        aria-label="Markdown changelog"
        value={markdown}
      />
      {result && <small role="status">{result}</small>}
    </div>
  );
}

function Findings({ items }: { items: string[] }) {
  return items.length ? (
    <ul className="release-findings">
      {items.map((w, i) => (
        <li key={i}>{w}</li>
      ))}
    </ul>
  ) : null;
}

export function ReleaseDialog({
  project,
  version,
  ...dialog
}: ToolDialogProps & { project: Project; version: ProductVersion }) {
  const { review: saved, warnings } = version.release;
  const rows = versionRows(project, version);
  const pending = rows.filter(({ task, required }) => required && task.stage !== "done");
  const changes = completedChanges(rows);
  const [date, setDate] = useState(saved?.date ?? localDay());
  const [summary, setSummary] = useState(saved?.summary ?? "");
  const [risks, setRisks] = useState(saved?.risks ?? "");
  const [checks, setChecks] = useState<ReleaseCheck[]>(saved?.checks ?? []);
  const [omitted, setOmitted] = useState(() =>
    changes.filter((c) => saved?.omitted.includes(c.taskId)).map((c) => c.taskId),
  );
  const [acknowledge, setAck] = useState(false);
  const [confirm, setConfirm] = useState(false);
  function update(index: number, change: Partial<ReleaseCheck>) {
    setChecks(checks.map((c, i) => (i === index ? { ...c, ...change } : c)));
  }
  const cleaned = checks.map((c) => ({ ...c, label: c.label.trim() }));
  const invalid =
    cleaned.some((c) => !c.label) ||
    new Set(cleaned.map((c) => c.label.toLowerCase())).size !== checks.length;
  const review = { date, summary: summary.trim(), risks: risks.trim(), checks: cleaned, omitted };
  const warn = !!(warnings.length || risks.trim());
  const remaining = checks.filter((c) => c.status !== "passed");
  const failed = remaining.filter((c) => c.status === "failed").length;
  const pendingCount = remaining.length - failed;
  const toResolve = [failed && failed + " failed", pendingCount && pendingCount + " pending"]
    .filter(Boolean)
    .join(" and ");
  const canShip =
    !invalid &&
    !!date &&
    date <= localDay() &&
    !remaining.length &&
    !pending.length &&
    changes.length > omitted.length &&
    (!warn || acknowledge);
  const log = changelog(version.name, review, changes);
  return (
    <Sheet {...dialog} title={confirm ? "Record release?" : "Review release"}>
      <form
        className="release-form"
        onChange={dialog.changed}
        onSubmit={(e) => {
          e.preventDefault();
          if (!date || invalid || (confirm && !canShip)) return;
          dialog.save(
            {
              type: "roadmap",
              projectId: project.id,
              action: {
                type: "review",
                id: version.id,
                review,
                ship: confirm,
                acknowledge: confirm && acknowledge,
              },
            },
            confirm ? "Release recorded." : "Release review saved.",
          );
        }}
      >
        {confirm ? (
          <div>
            <p>
              Record <strong>{version.name}</strong> as shipped on {formatDay(date)} with {changes.length}{" "}
              completed {changes.length === 1 ? "task" : "tasks"}? The release record will be locked.
              Unfinished optional tasks will have no assigned version.
            </p>
            <Findings items={warnings} />
            {review.risks && <p className="preserve-lines">{review.risks}</p>}
            <Changelog markdown={log} />
          </div>
        ) : (
          <fieldset disabled={dialog.busy} className="tool-fields">
            <h3>{version.name}</h3>
            <p className="hint">
              {changes.length} of {rows.length} tasks done · {pending.length} required remaining
            </p>
            <Findings
              items={pending.map(
                ({ task }) =>
                  task.code + " · Required · " + task.title + (task.archived ? " (archived)" : ""),
              )}
            />
            <label>
              Release date
              <input
                required
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            {date > localDay() && <p className="hint">A future date can only be saved as a draft.</p>}
            <div className="tool-line">
              <strong>Release checks</strong>
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  dialog.changed();
                  setChecks([...checks, { label: "", status: "pending" }]);
                }}
              >
                <Plus />
                Add check
              </button>
            </div>
            {checks.map((c, i) => (
              <div key={i} className="milestone-line">
                <input
                  aria-label={"Release check " + (i + 1)}
                  required
                  autoFocus={!c.label}
                  value={c.label}
                  onChange={(e) => update(i, { label: e.target.value, status: "pending" })}
                  placeholder="e.g. Clean install"
                />
                <select
                  aria-label={"Result " + (i + 1)}
                  value={c.status}
                  onChange={(e) => update(i, { status: e.target.value as ReleaseCheck["status"] })}
                >
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                  <option value="passed">Passed</option>
                </select>
                <button
                  type="button"
                  className="icon"
                  aria-label={"Remove check " + (i + 1)}
                  onClick={() => {
                    dialog.changed();
                    setChecks(checks.filter((_, j) => j !== i));
                  }}
                >
                  <X />
                </button>
              </div>
            ))}
            {invalid && <p className="hint">Give each check a distinct name.</p>}
            {!!remaining.length && (
              <p className="hint" role="status">
                Resolve {toResolve} {remaining.length === 1 ? "check" : "checks"} before shipping.
              </p>
            )}
            <h4>Outstanding risks</h4>
            <Findings items={warnings} />
            <label>
              Release risks
              <textarea
                placeholder="Known limitations or workarounds"
                rows={2}
                value={risks}
                onChange={(e) => {
                  setAck(false);
                  setRisks(e.target.value);
                }}
              />
            </label>
            {warn && (
              <label className="tool-check">
                <input type="checkbox" checked={acknowledge} onChange={(e) => setAck(e.target.checked)} />I
                accept the outstanding risks
              </label>
            )}
            <h4>Changelog</h4>
            <p className="hint">All completed tasks ship. Choose which ones to mention in the changelog.</p>
            {changes.map((c) => (
              <label key={c.taskId} className="tool-check">
                <input
                  type="checkbox"
                  aria-label={"Mention " + c.code}
                  checked={!omitted.includes(c.taskId)}
                  onChange={(e) =>
                    setOmitted(
                      e.target.checked ? omitted.filter((t) => t !== c.taskId) : [...omitted, c.taskId],
                    )
                  }
                />
                {c.code} · {c.title}
              </label>
            ))}
            {changes.length === omitted.length && (
              <p className="hint">Select at least one completed task to record a release.</p>
            )}
            <label>
              Summary
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="What changed for the user?"
              />
            </label>
            <Changelog key={log} markdown={log} />
          </fieldset>
        )}
        {dialog.error}
        <footer>
          {confirm ? (
            <>
              <button
                disabled={dialog.busy}
                className="subtle"
                type="button"
                onClick={() => {
                  dialog.changed();
                  setConfirm(false);
                }}
              >
                Back to review
              </button>
              <button disabled={dialog.busy || !canShip} type="submit" className="primary">
                Confirm release
              </button>
            </>
          ) : (
            <>
              <button type="submit" className="secondary" disabled={invalid || !date || dialog.busy}>
                Save draft
              </button>
              <button
                type="button"
                className="primary"
                disabled={!canShip || dialog.busy}
                onClick={(e) => {
                  e.preventDefault();
                  dialog.changed();
                  setConfirm(true);
                }}
              >
                Record release
              </button>
            </>
          )}
        </footer>
      </form>
    </Sheet>
  );
}

export function Shipped({ version }: { version: ProductVersion }) {
  const { shipment, review, warnings } = version.release;
  if (!shipment || !review) return null;
  return (
    <article className="version-detail shipped">
      <header>
        <small>
          <CheckCircle weight="fill" /> Shipped · {formatDay(review.date)}
        </small>
        <h2>{version.name}</h2>
      </header>
      <Changelog markdown={changelog(version.name, review, shipment.changes)} />
      <section>
        <h3>Shipped work · {shipment.changes.length}</h3>
        {shipment.changes.map((c) => (
          <p key={c.taskId}>
            {c.code} · {c.title}{" "}
            <small>
              {c.required ? "Required" : "Optional"}
              {review.omitted.includes(c.taskId) ? " · Omitted from changelog" : ""}
            </small>
          </p>
        ))}
      </section>
      {!!shipment.sprints.length && (
        <section>
          <h3>Sprint coverage at release</h3>
          {shipment.sprints.map((s) => (
            <p key={s.number}>
              Sprint {s.number} · {s.goal}{" "}
              <small>
                ({s.tasks} {s.tasks === 1 ? "task" : "tasks"})
              </small>
            </p>
          ))}
        </section>
      )}
      {!!(version.goals.length || version.milestones.length) && (
        <section>
          <h3>Release plan</h3>
          {version.goals.map((g) => (
            <p key={g}>{g}</p>
          ))}
          {version.milestones.map((m) => (
            <p key={m.name}>
              {m.done ? "Complete" : "Open"} · {m.name}
            </p>
          ))}
        </section>
      )}
      {!!review.checks.length && (
        <section>
          <h3>Passed checks</h3>
          {review.checks.map((c) => (
            <p key={c.label}>{c.label}</p>
          ))}
        </section>
      )}
      {!!(warnings.length || review.risks) && (
        <section>
          <h3>Accepted risks</h3>
          <Findings items={warnings} />
          <p className="preserve-lines">{review.risks}</p>
        </section>
      )}
    </article>
  );
}
