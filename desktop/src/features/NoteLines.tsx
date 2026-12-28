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

export function NoteLines({ note, nextFirst = false }: { note: Note; nextFirst?: boolean }) {
  const last = note.lastResult && (
    <>
      <dt>Last result</dt>
      <dd>{note.lastResult}</dd>
    </>
  );
  return (
    <dl className="note-lines">
      {!nextFirst && last}
      {note.nextAction && (
        <>
          <dt className={nextFirst ? "next-action" : undefined}>Next action</dt>
          <dd>{note.nextAction}</dd>
        </>
      )}
      {nextFirst && last}
      {note.reference && (
        <>
          <dt>Reference</dt>
          <dd>{note.reference}</dd>
        </>
      )}
    </dl>
  );
}
