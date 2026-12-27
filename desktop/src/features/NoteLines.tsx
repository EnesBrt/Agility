import { useEffect, useState } from "react";
import type { Note } from "../workspace/client";
import { age } from "../workspace/view";

export function When({ time }: { time: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const handle = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(handle);
  }, [time]);
  const date = new Date(time);
  return <time title={date.toLocaleString()}>{age(time, now)}</time>;
}

export function NoteLines({ note }: { note: Note }) {
  return (
    <dl className="note-lines">
      {note.lastResult && (
        <>
          <dt>Last result</dt>
          <dd>{note.lastResult}</dd>
        </>
      )}
      {note.nextAction && (
        <>
          <dt>Next action</dt>
          <dd>{note.nextAction}</dd>
        </>
      )}
      {note.reference && (
        <>
          <dt>Reference</dt>
          <dd>{note.reference}</dd>
        </>
      )}
    </dl>
  );
}
