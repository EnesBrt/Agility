import { useState } from "react";
import { CaretDown, Trash } from "@phosphor-icons/react";
import type { Sprint, WorkSession } from "../workspace/client";
import { sessionCount } from "../workspace/sprints";
import { Sheet, type DialogProps } from "./Dialog";

export function SessionTime({ entry }: { entry: WorkSession }) {
  const date = new Date(entry.loggedAt);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
    </time>
  );
}

export function SessionLog({ sprint, remove }: { sprint: Sprint; remove?: (entry: WorkSession) => void }) {
  const [latest] = sprint.sessions;
  if (!latest) return null;
  return (
    <details className="session-log">
      <summary>
        <CaretDown aria-hidden />
        Session log
        <small>
          Last entry <SessionTime entry={latest} />
        </small>
      </summary>
      <ol aria-label="Logged sessions" reversed>
        {sprint.sessions.map((entry, index) => {
          const number = sprint.sessions.length - index;
          return (
            <li key={entry.id}>
              <div>
                <strong>Session {number}</strong>
                <SessionTime entry={entry} />
                {entry.note && <p>{entry.note}</p>}
              </div>
              {remove && (
                <button
                  className="icon"
                  aria-label={"Remove session " + number}
                  onClick={() => remove(entry)}
                >
                  <Trash aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

export function LogSessionDialog({
  sprint,
  save,
  clearError,
  ...dialog
}: DialogProps & {
  sprint: Sprint;
  save: (note: string) => void;
  clearError: () => void;
}) {
  const [note, setNote] = useState("");
  return (
    <Sheet {...dialog} title="Log a work session">
      <form
        className="session-form"
        onSubmit={(event) => {
          event.preventDefault();
          save(note.trim());
        }}
      >
        <p className="session-caption">
          Sprint {sprint.number} · {sessionCount(sprint)}
        </p>
        <p>
          Count one completed session toward <strong>{sprint.goal}</strong>. Your tasks stay in place.
        </p>
        <label>
          <span>
            Session note <small>(optional)</small>
          </span>
          <textarea
            autoFocus
            disabled={dialog.busy}
            rows={3}
            value={note}
            placeholder="What changed during this session?"
            onChange={(event) => {
              setNote(event.target.value);
              clearError();
            }}
          />
        </label>
        {dialog.error}
        <footer>
          <button type="button" className="secondary" disabled={dialog.busy} onClick={dialog.close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={dialog.busy}>
            {dialog.busy ? "Saving…" : "Log session"}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
