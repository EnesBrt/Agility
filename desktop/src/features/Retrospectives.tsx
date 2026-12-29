import { useState } from "react";
import { ArrowClockwise, Plus } from "@phosphor-icons/react";
import type { Project } from "../workspace/client";
import {
  outcomeNames,
  previousImprovement,
  periodTitle,
  type ExperimentOutcome,
  type Retrospective,
} from "../workspace/retrospectives";
import { Sheet } from "./Dialog";
import { ToolFooter, type ProjectTools, type ToolDialogProps } from "./ProjectTools";

function Reflect({
  project,
  draft,
  ...dialog
}: ToolDialogProps & { project: Project; draft?: Retrospective }) {
  const past = project.sprints.filter((s) => s.endedAt !== null);
  const previous = previousImprovement(project);
  const [sprint, setSprint] = useState(draft ? (draft.sprintId ?? "") : (past[0]?.id ?? ""));
  const [outcome, setOutcome] = useState<ExperimentOutcome | "">(draft?.outcome ?? "");
  const [worked, setWorked] = useState(draft?.worked ?? "");
  const [friction, setFriction] = useState(draft?.friction ?? "");
  const [improvement, setImprovement] = useState(draft?.improvement ?? "");
  const ready = !!((!previous || outcome) && improvement.trim() && (worked.trim() || friction.trim()));
  function save(finish: boolean) {
    if (finish && !ready) return;
    dialog.save(
      {
        type: "retro",
        projectId: project.id,
        action: {
          type: "save",
          id: draft?.id,
          finish,
          reflection: {
            sprintId: sprint || null,
            outcome: outcome || null,
            worked: worked.trim(),
            friction: friction.trim(),
            improvement: improvement.trim(),
          },
        },
      },
      finish ? "Retrospective saved to Insights and Journal." : "Retrospective draft saved.",
    );
  }
  return (
    <Sheet {...dialog} title={draft ? "Continue retrospective" : "New retrospective"}>
      <form
        className="retro-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(true);
        }}
        onChange={dialog.changed}
      >
        <fieldset className="tool-fields" disabled={dialog.busy}>
          <label>
            Reflect on
            <select value={sprint} onChange={(e) => setSprint(e.target.value)}>
              <option value="">Whole project</option>
              {past.map((s) => (
                <option key={s.id} value={s.id}>
                  Sprint {s.number} · {s.goal}
                </option>
              ))}
            </select>
          </label>
          {previous && (
            <div className="previous-experiment">
              <strong>Last improvement</strong>
              <p className="preserve-lines">{previous}</p>
              <label>
                How did it go?
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as ExperimentOutcome | "")}
                >
                  <option value="">Choose a result</option>
                  {Object.entries(outcomeNames).map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p className="hint">One observation is enough. Write what helped or what slowed you down.</p>
          <label>
            What worked?
            <textarea
              rows={2}
              value={worked}
              onChange={(e) => setWorked(e.target.value)}
              placeholder="What would you repeat?"
            />
          </label>
          <label>
            What got in the way?
            <textarea
              rows={2}
              value={friction}
              onChange={(e) => setFriction(e.target.value)}
              placeholder="Where did you lose time or context?"
            />
          </label>
          <label>
            One improvement to try next
            <textarea
              rows={2}
              value={improvement}
              onChange={(e) => setImprovement(e.target.value)}
              placeholder="Choose a small, specific change"
            />
          </label>
          <p className="hint">Finish to save a permanent record and revisit this improvement next time.</p>
        </fieldset>
        {dialog.error}
        <footer>
          <button type="button" className="secondary" disabled={dialog.busy} onClick={() => save(false)}>
            Save draft
          </button>
          <button type="submit" className="primary" disabled={dialog.busy || !ready}>
            Finish retrospective
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

function DiscardReflection({
  draft,
  project,
  ...dialog
}: ToolDialogProps & { draft: Retrospective; project: Project }) {
  return (
    <Sheet {...dialog} title="Discard retrospective draft?">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dialog.save(
            { type: "retro", projectId: project.id, action: { type: "discard", id: draft.id } },
            "Retrospective draft discarded.",
          );
        }}
      >
        <p>This removes the unfinished reflection. Completed retrospectives stay in Insights and Journal.</p>
        <ToolFooter dialog={dialog} label="Discard draft" />
      </form>
    </Sheet>
  );
}

export function Retrospectives({ project, openDialog }: Pick<ProjectTools, "project" | "openDialog">) {
  const last = previousImprovement(project);
  const draft = project.retrospectives.find((r) => r.completedAt === null);
  const saved = project.retrospectives.filter((r) => r.completedAt !== null);
  return (
    <section className="retrospectives">
      <div className="retro-start">
        <ArrowClockwise aria-hidden weight="duotone" />
        <div>
          <h2>{last ? "Last improvement" : "Take a moment to reflect"}</h2>
          <p className="preserve-lines">
            {last || "Keep one thing that helped and choose a small improvement for your next session."}
          </p>
          <div className="row-actions">
            <button
              className="primary"
              onClick={() => openDialog((d) => <Reflect {...d} project={project} draft={draft} />)}
            >
              {!draft && <Plus />}
              {draft ? "Continue retrospective" : "New retrospective"}
            </button>
            {draft && (
              <button
                className="subtle"
                onClick={() =>
                  openDialog((d) => <DiscardReflection {...d} project={project} draft={draft} />)
                }
              >
                Discard draft
              </button>
            )}
          </div>
        </div>
      </div>
      {saved.map((r) => (
        <article className="retro-history" key={r.id}>
          <header className="tool-line">
            <h3>{periodTitle(project, r.sprintId)}</h3>
            <small>{new Date(r.completedAt!).toLocaleDateString(undefined, { dateStyle: "medium" })}</small>
          </header>
          <dl>
            {r.outcome && (
              <>
                <dt>Last improvement · {outcomeNames[r.outcome]}</dt>
                <dd>{r.previous}</dd>
              </>
            )}
            {r.worked && (
              <>
                <dt>What worked</dt>
                <dd>{r.worked}</dd>
              </>
            )}
            {r.friction && (
              <>
                <dt>What got in the way</dt>
                <dd>{r.friction}</dd>
              </>
            )}
            <dt>Next improvement</dt>
            <dd>{r.improvement}</dd>
          </dl>
        </article>
      ))}
    </section>
  );
}
