import { useEffect, useEffectEvent, useRef, useState } from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { messageFor, type Fields, type Finish, type Home, type NoteChange } from "../workspace/client";
import { emptyFields, noteFields, sameFields } from "../workspace/view";
import type { NoteSession } from "../workspace/notes";
import { Sheet } from "./Dialog";

type Phase = "idle" | "pending" | "stored";
export function NoteDialog({
  session,
  pause,
  done,
}: {
  session: NoteSession;
  pause: boolean;
  done: (home: Home, finish: Finish) => void;
}) {
  const { task } = session;
  const [fields, setFields] = useState(() => noteFields(task));
  const [phase, setPhase] = useState<Phase>(task.draft ? "stored" : "idle");
  const [failure, setFailure] = useState<{ reason: unknown; finish?: Finish }>();
  const [busy, setBusy] = useState(false);
  const closing = useRef(false);
  const latest = useRef(fields);
  const idle = useRef<number | undefined>(undefined);
  const checkpoint = useRef<number | undefined>(undefined);
  const dirty = !sameFields(fields, task.note ?? emptyFields);
  const blank = Object.values(fields).every((value: string) => !value.trim());
  const clearing = blank && !!task.note;
  const saving: NoteChange = clearing
    ? { type: "clear" }
    : dirty && !blank
      ? { type: "replace", fields }
      : { type: "keep" };

  function cancelPendingSave() {
    window.clearTimeout(idle.current);
    window.clearTimeout(checkpoint.current);
    checkpoint.current = undefined;
  }

  async function flush() {
    if (closing.current) return;
    cancelPendingSave();
    const current = latest.current;
    setPhase("pending");
    try {
      await session.flush(current);
      if (!closing.current && latest.current === current) {
        setFailure(undefined);
        setPhase(sameFields(current, task.note ?? emptyFields) ? "idle" : "stored");
      }
    } catch (reason) {
      if (!closing.current) setFailure({ reason });
    }
  }

  function update(part: Partial<Fields>) {
    const next = { ...latest.current, ...part };
    latest.current = next;
    setFields(next);
    setPhase("pending");
    setFailure(undefined);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => void flush(), 500);
    // Continuous typing can keep the idle timer from ever firing. Keep
    // one deadline for the whole burst and always flush the latest text.
    checkpoint.current ??= window.setTimeout(() => void flush(), 2000);
  }

  async function finish(intent: Finish) {
    if (closing.current) return;
    closing.current = true;
    setBusy(true);
    cancelPendingSave();
    setFailure(undefined);
    try {
      done(await session.finish(intent, latest.current), intent);
    } catch (reason) {
      closing.current = false;
      setBusy(false);
      setFailure({ reason, finish: intent });
    }
  }

  const close = () => void finish({ type: "leave" });
  const requestClose = useEffectEvent(close);
  const blur = useEffectEvent(() => {
    if (phase === "pending" && !failure) void flush();
  });
  useEffect(() => {
    const detach = session.onClose(() => requestClose());
    const onBlur = () => blur();
    window.addEventListener("blur", onBlur);
    return () => {
      cancelPendingSave();
      window.removeEventListener("blur", onBlur);
      detach();
    };
  }, [session]);

  const title = pause ? "Pause task" : task.draft ? "Continue draft" : "Resume note";
  const confirm = clearing
    ? pause
      ? "Clear note & pause"
      : "Clear note"
    : pause
      ? dirty
        ? "Save & pause"
        : "Pause task"
      : "Save note";
  const status =
    phase === "stored"
      ? "Draft saved locally"
      : phase === "pending"
        ? "Saving draft…"
        : "All fields are optional.";

  return (
    <Sheet title={title} busy={busy} close={close} error={null}>
      <form
        className="note-form"
        onSubmit={(e) => {
          e.preventDefault();
          void finish({ type: "save", note: saving, pause });
        }}
        onBlur={() => {
          if (phase === "pending" && !failure) void flush();
        }}
      >
        <p className="hint">
          {task.code} · {task.title}
        </p>
        {task.draft && (
          <p className="info">Recovered draft. Your saved note stays unchanged until you save.</p>
        )}
        <label>
          Last result
          <textarea
            autoFocus
            rows={2}
            disabled={busy}
            value={fields.lastResult}
            placeholder="What worked? What changed?"
            onChange={(e) => update({ lastResult: e.target.value })}
          />
        </label>
        <label>
          Next action
          <textarea
            rows={2}
            disabled={busy}
            value={fields.nextAction}
            placeholder="Where will you start next time?"
            onChange={(e) => update({ nextAction: e.target.value })}
          />
        </label>
        <label>
          Reference (optional)
          <input
            disabled={busy}
            value={fields.reference}
            placeholder="A file, link or test name"
            onChange={(e) => update({ reference: e.target.value })}
          />
        </label>
        <div className="row-actions">
          {!failure && <small role="status">{busy ? "Saving…" : status}</small>}
          {!blank && (
            <button className="subtle" type="button" disabled={busy} onClick={() => update(emptyFields)}>
              Clear fields
            </button>
          )}
          {(dirty || task.draft || failure) && (
            <button
              className="subtle"
              type="button"
              disabled={busy}
              onClick={() => void finish({ type: "discard" })}
            >
              Discard draft
            </button>
          )}
        </div>
        {clearing && <p className="info">Clearing this note will remove the saved next step.</p>}
        {failure && (
          <div className="alert" role="alert">
            <WarningCircle />
            <span>{messageFor(failure.reason)} Your text is still here.</span>
            <button
              type="button"
              onClick={() => (failure.finish ? void finish(failure.finish) : void flush())}
            >
              Retry
            </button>
          </div>
        )}
        <footer>
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            {dirty ? "Keep draft" : "Cancel"}
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || (!pause && !task.draft && saving.type === "keep")}
          >
            {confirm}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
