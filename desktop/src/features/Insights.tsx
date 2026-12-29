import { TaskPages } from "./TaskPages";
import { SuggestTask } from "./Suggestions";
import { Retrospectives } from "./Retrospectives";
import { useEffect, useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import type { Project, Task } from "../workspace/client";
import { blockers } from "../workspace/dependencies";
import { cycleText, insights, ranges, type RangeDays } from "../workspace/insights";
import { columnName } from "../workspace/view";
import { estimateText } from "../workspace/planning";
import type { ProjectTools } from "./ProjectTools";

type Report = ReturnType<typeof insights>;

function CompletionChart({
  report,
  project,
  inspect,
}: {
  report: Report;
  project: Project;
  inspect: (t: Task) => void;
}) {
  const [selected, setSelected] = useState<number>();
  const { buckets } = report;
  const max = Math.max(1, ...buckets.map((b) => b.changes.length));
  const chosen = buckets.find((b) => b.start === selected) ?? buckets[buckets.length - 1]!;
  return (
    <section className="completion-chart">
      <header className="tool-line">
        <h2>Completion trend</h2>
        <small>{buckets.length === 7 ? "Daily" : "Weekly"} · Select a period for details</small>
      </header>
      <div className="trend-bars" role="group" aria-label="Completions by period">
        {buckets.map((b) => (
          <button
            key={b.start}
            aria-pressed={chosen === b}
            onClick={() => setSelected(b.start)}
            aria-description={
              b.period +
              " · " +
              (b.tracked ? b.changes.length + " completed" : "Not tracked") +
              " · " +
              b.sessions +
              " sessions"
            }
          >
            <span className="trend-column">
              <strong>{b.tracked ? b.changes.length : "–"}</strong>
              <span className="trend-fill" style={{ height: (b.changes.length / max) * 77 + "%" }} />
            </span>
            <small>{b.label}</small>
          </button>
        ))}
      </div>
      <div className="period-detail" aria-live="polite">
        <div className="tool-line">
          <strong>{chosen.period}</strong>
          <small>
            {chosen.tracked ? chosen.changes.length + " completed" : "Before tracking"} · {chosen.sessions}{" "}
            {chosen.sessions === 1 ? "session" : "sessions"}
          </small>
        </div>
        {chosen.changes.map(({ task, cycle }, index) => (
          <button className="tool-line metric-task" key={task.id + index} onClick={() => inspect(task)}>
            <span>
              {task.code} · {task.title}
            </span>
            <small>
              {cycle.startedAt !== null && cycle.completedAt !== null && cycle.startedAt <= cycle.completedAt
                ? cycleText(cycle.completedAt - cycle.startedAt) + " elapsed"
                : "Cycle unknown"}
            </small>
          </button>
        ))}
      </div>
      <p className="tool-muted">
        Tracking since {new Date(project.trackingSince).toLocaleDateString()}. A dash marks earlier periods.
        Each move into Done counts once, including a new completion after reopening.
      </p>
    </section>
  );
}

function SprintProgress({ report }: { report: Report }) {
  const [selection, select] = useState("");
  const item = report.sprints.find((s) => s.sprint.id === selection) ?? report.sprints[0];
  return (
    <section className="insight-block">
      <header className="tool-line">
        <h2>Sprint progress</h2>
        {item && (
          <select
            aria-label="Sprint progress"
            value={item.sprint.id}
            onChange={(e) => select(e.target.value)}
          >
            {report.sprints.map(({ sprint: s }) => (
              <option key={s.id} value={s.id}>
                Sprint {s.number} ·{" "}
                {s.endedAt !== null ? "Closed" : s.startedAt === null ? "Draft" : "Active"}
              </option>
            ))}
          </select>
        )}
      </header>
      {item ? (
        <>
          <h3>{item.sprint.goal}</h3>
          <div className="scope-meter">
            {!!item.total && (
              <progress aria-label="Essential tasks completed" max={item.total} value={item.done} />
            )}
            <span>
              {item.total ? item.done + " of " + item.total + " essential tasks done" : "No essential tasks"}
            </span>
          </div>
          <p className="tool-muted">
            {item.finished} of {item.sprint.items.length} total done · {item.optional.length} optional ·{" "}
            {item.sprint.sessions.length} sessions logged
          </p>
          {item.sprint.endedAt !== null && <small>Results at sprint close</small>}
        </>
      ) : (
        <p className="tool-muted">Plan a sprint to see essential work and session totals.</p>
      )}
    </section>
  );
}

function Attention({
  report,
  project,
  inspect,
}: {
  report: Report;
  project: Project;
  inspect: (task: Task) => void;
}) {
  const [type, pick] = useState<"blockers" | "debt">("blockers");
  const tasks = report[type];
  return (
    <section className="insight-block">
      <header className="tool-line">
        <h2>Open work</h2>
        <small>Current board · All dates</small>
      </header>
      <div className="tabs">
        <button aria-pressed={type === "blockers"} onClick={() => pick("blockers")}>
          Blocked · {report.blockers.length}
        </button>
        <button aria-pressed={type === "debt"} onClick={() => pick("debt")}>
          Technical debt · {report.debt.length}
        </button>
      </div>
      {type === "debt" && (
        <p className="tool-muted">Mark technical debt in the task editor or add the “debt” label.</p>
      )}
      {!tasks.length && (
        <p className="tool-muted">
          {type === "blockers" ? "No open tasks are blocked." : "No open tasks are marked as debt."}
        </p>
      )}
      <TaskPages key={type} name={type === "blockers" ? "Blocked" : "Technical debt"} tasks={tasks}>
        {(t) => (
          <button className="tool-line metric-task" key={t.id} onClick={() => inspect(t)}>
            <span>
              <strong>
                {t.code} · {t.title}
              </strong>
              <small>
                {type === "blockers"
                  ? blockers(project, t).join(" · ")
                  : columnName(project, t) +
                    (t.plan.estimateMinutes ? " · Estimate " + estimateText(t.plan.estimateMinutes) : "")}
              </small>
              {type === "blockers" && t.links.unblock && <small>Next · {t.links.unblock}</small>}
            </span>
            <ArrowRight />
          </button>
        )}
      </TaskPages>
    </section>
  );
}

export function Insights({ project, inspect, openDialog }: ProjectTools) {
  const [reflect, setReflect] = useState(false);
  const [range, setRange] = useState<RangeDays>(28);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [project]);
  const report = insights(project, range, now);
  return (
    <section className="page product-page insights">
      <div className="page-head">
        <h1 tabIndex={-1}>Insights</h1>
        <SuggestTask project={project} inspect={inspect} openDialog={openDialog} />
      </div>
      <div className="tool-line insights-toolbar">
        <div className="tabs">
          <button aria-pressed={!reflect} onClick={() => setReflect(false)}>
            Overview
          </button>
          <button aria-pressed={reflect} onClick={() => setReflect(true)}>
            Retrospectives
          </button>
        </div>
        {!reflect && (
          <div className="period-controls" role="group" aria-label="Report period">
            {ranges.map((n) => (
              <button key={n} aria-pressed={n === range} onClick={() => setRange(n)}>
                {n} days
              </button>
            ))}
          </div>
        )}
      </div>
      {reflect ? (
        <Retrospectives project={project} openDialog={openDialog} />
      ) : (
        <>
          <dl className="report-totals">
            <div>
              <dt>Throughput</dt>
              <dd>{report.completions}</dd>
              <dd>
                <small>Completions in {range} days</small>
              </dd>
            </div>
            <div>
              <dt>Median cycle time</dt>
              <dd>{cycleText(report.median)}</dd>
              <dd>
                <small>
                  {report.measured ? "Elapsed · " + report.measured + " measured" : "No measured cycles"}
                </small>
              </dd>
            </div>
            <div>
              <dt>Logged sessions</dt>
              <dd>{report.sessions}</dd>
              <dd>
                <small>
                  Across {report.sessionDays} {report.sessionDays === 1 ? "day" : "days"}
                </small>
              </dd>
            </div>
          </dl>
          <p className="tool-muted time-note">
            Cycle time includes breaks and waiting. Sessions count only when you log them. Neither measures
            hours worked.
          </p>
          <CompletionChart key={range} report={report} project={project} inspect={inspect} />
          <SprintProgress report={report} />
          <Attention report={report} project={project} inspect={inspect} />
        </>
      )}
    </section>
  );
}
