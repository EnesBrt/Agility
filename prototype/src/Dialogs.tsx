import { useState, type ReactNode } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import {
  Archive,
  ArrowCounterClockwise,
  ArrowRight,
  ArrowsDownUp,
  Check,
  NotePencil,
  Pause,
  PencilSimple,
  Play,
  X,
} from "@phosphor-icons/react";
import {
  age,
  column,
  eligible,
  emptyDetails,
  emptyNote,
  priorities,
  sameNote,
  stages,
  types,
  type Task,
  type Note,
  type Project,
  type Details,
  type Stage,
} from "./workspace";
import { StageLabel } from "./Board";

export type Panel =
  | { kind: "create" }
  | { kind: "project"; project?: Project }
  | { kind: "detail" | "edit" | "move" | "note" | "pause"; id: string }
  | { kind: "restore" }
  | {
      kind: "confirm";
      title: string;
      description: string;
      label: string;
      cancel?: string;
      accept: () => void;
      back?: Panel;
    };

export function Sheet({
  title,
  onClose,
  children,
  error,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  error?: ReactNode;
}) {
  return (
    <ModalOverlay
      className="overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="modal">
        <Dialog className="sheet" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" className="icon" aria-label="Close" onClick={onClose}>
              <X />
            </button>
          </header>
          {children}
          {error}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function Foot({
  onCancel,
  cancel = "Cancel",
  label,
  disabled,
  onClick,
}: {
  onCancel: () => void;
  cancel?: string;
  label: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <footer>
      <button type="button" className="secondary" onClick={onCancel}>
        {cancel}
      </button>
      <button
        type={onClick ? "button" : "submit"}
        disabled={disabled}
        className="primary"
        onClick={onClick}
      >
        {label}
      </button>
    </footer>
  );
}

export function ProjectForm({
  project,
  save,
  cancel,
}: {
  project?: Project;
  save: (name: string, goal: string) => void;
  cancel: () => void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [goal, setGoal] = useState(project?.goal ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) save(name, goal);
      }}
    >
      <label>
        Project name
        <input
          autoFocus
          required
          maxLength={80}
          value={name}
          placeholder="e.g. Reading list"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Goal (optional)
        <textarea
          rows={3}
          maxLength={500}
          value={goal}
          placeholder="What do you want to achieve?"
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <Foot
        onCancel={cancel}
        label={project ? "Save changes" : "Create project"}
        disabled={!name.trim()}
      />
    </form>
  );
}

export function TaskForm({
  task,
  project,
  save,
  cancel,
}: {
  task?: Task;
  project: Project;
  save: (details: Details) => void;
  cancel: () => void;
}) {
  const { title, description, type, priority } = task ?? emptyDetails;
  const [value, setValue] = useState<Details>({ title, description, type, priority });
  const update = (part: Partial<Details>) => setValue({ ...value, ...part });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value.title.trim()) save(value);
      }}
    >
      <p className="hint">
        {project.name} · {task?.stage ?? "Backlog"}
      </p>
      <label>
        Title
        <input
          autoFocus
          required
          maxLength={160}
          value={value.title}
          placeholder="What needs doing?"
          onChange={(e) => update({ title: e.target.value })}
        />
      </label>
      <label>
        Description (optional)
        <textarea
          rows={3}
          value={value.description}
          placeholder="Add context or a way to check the result."
          onChange={(e) => update({ description: e.target.value })}
        />
      </label>
      <div className="field-row">
        <label>
          Type
          <select
            value={value.type}
            onChange={(e) => update({ type: e.target.value as Details["type"] })}
          >
            {types.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select
            value={value.priority}
            onChange={(e) => update({ priority: e.target.value as Details["priority"] })}
          >
            {priorities.map((priority) => (
              <option key={priority}>{priority}</option>
            ))}
          </select>
        </label>
      </div>
      <Foot
        onCancel={cancel}
        label={task ? "Save changes" : "Create task"}
        disabled={!value.title.trim()}
      />
    </form>
  );
}

export function NoteLines({ note }: { note: Note }) {
  return (
    <dl className="note-lines">
      {note.result && (
        <>
          <dt>Last result</dt>
          <dd>{note.result}</dd>
        </>
      )}
      {note.next && (
        <>
          <dt>Next action</dt>
          <dd>{note.next}</dd>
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

export function NoteForm({
  task,
  pause,
  save,
  cancel,
  discard,
  onDraft,
}: {
  task: Task;
  pause: boolean;
  onDraft: (draft: Note) => void;
  save: (value: Note) => void;
  cancel: (value: Note) => void;
  discard: () => void;
}) {
  const { result, next, reference } = task.draft ?? task.note ?? emptyNote;
  const [value, setNote] = useState<Note>({ result, next, reference });
  function setValue(next: Note) {
    setNote(next);
    onDraft(next);
  }
  const dirty = !sameNote(task.note ?? emptyNote, value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(value);
      }}
    >
      <p className="hint">
        {task.id} · {task.title}
      </p>
      {task.draft && (
        <p className="info">Recovered draft. Your saved note stays unchanged until you save.</p>
      )}
      <label>
        Last result
        <textarea
          autoFocus
          name="result"
          rows={2}
          value={value.result}
          placeholder="What worked? What changed?"
          onChange={(e) => setValue({ ...value, result: e.target.value })}
        />
      </label>
      <label>
        Next action
        <textarea
          name="next"
          rows={2}
          value={value.next}
          placeholder="What would you do first next time?"
          onChange={(e) => setValue({ ...value, next: e.target.value })}
        />
      </label>
      <label>
        Reference (optional)
        <input
          name="reference"
          placeholder="A file, link or test name"
          value={value.reference}
          onChange={(e) => setValue({ ...value, reference: e.target.value })}
        />
      </label>
      <div className="row-actions">
        {(task.note || dirty) && (
          <button type="button" className="subtle" onClick={() => setValue(emptyNote)}>
            Clear fields
          </button>
        )}
        {(dirty || task.draft) && (
          <button type="button" className="subtle" onClick={discard}>
            Discard draft
          </button>
        )}
      </div>
      <Foot
        onCancel={() => cancel(value)}
        cancel={dirty ? "Keep draft" : "Cancel"}
        label={pause ? (dirty ? "Save & pause" : "Pause task") : "Save note"}
      />
    </form>
  );
}

export function MoveForm({
  task,
  project,
  move,
  cancel,
}: {
  task: Task;
  project: Project;
  move: (stage: Stage, index: number) => void;
  cancel: () => void;
}) {
  const [stage, setStage] = useState(task.stage);
  const [index, setIndex] = useState(column(project, task.stage).indexOf(task));
  const others = column(project, stage).filter((t) => t.id !== task.id);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        move(stage, index);
      }}
    >
      <p className="hint">
        {task.id} · {task.title}
      </p>
      <label>
        Column
        <select
          autoFocus
          value={stage}
          onChange={(e) => {
            const next = e.target.value as Stage;
            setStage(next);
            setIndex(column(project, next).filter((t) => t.id !== task.id).length);
          }}
        >
          {stages.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        Position
        <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
          {others.map((t, i) => (
            <option key={t.id} value={i}>
              {i + 1}. Before {t.title}
            </option>
          ))}
          <option value={others.length}>
            {others.length + 1}. {others.length ? "At the end" : "First in column"}
          </option>
        </select>
      </label>
      <Foot onCancel={cancel} label="Move task" />
    </form>
  );
}

type TaskHandlers = {
  task: Task;
  focused: boolean;
  open: (what: "pause" | "edit" | "note" | "move") => void;
  move: (stage: Stage) => void;
  resume: () => void;
  archive: () => void;
};

export function TaskDetail({ task, focused, open, move, resume, archive }: TaskHandlers) {
  return (
    <div className="detail">
      <div className="metadata">
        <StageLabel stage={task.stage} />
        <span>
          {task.type} · {task.priority} priority
        </span>
      </div>
      <h3>{task.title}</h3>
      {task.description && <p className="description">{task.description}</p>}
      {(task.note || eligible(task.stage) || task.draft) && (
        <section className="detail-note">
          <div className="between">
            <h4>Resume note</h4>
            {task.note && <small>Saved {age(task.note.saved)}</small>}
          </div>
          {task.note ? <NoteLines note={task.note} /> : <p>No next step saved yet.</p>}
          {!task.archived && (
            <button className="text-action" onClick={() => open("note")}>
              <NotePencil />
              {task.draft ? "Continue draft" : task.note ? "Edit note" : "Add note"}
            </button>
          )}
        </section>
      )}
      {!task.archived && (
        <div className="row-actions">
          <button className="subtle" onClick={() => open("edit")}>
            <PencilSimple />
            Edit task
          </button>
          <button className="subtle" onClick={() => open("move")}>
            <ArrowsDownUp />
            Move
          </button>
          <button className="subtle" onClick={archive}>
            <Archive />
            Archive
          </button>
        </div>
      )}
      <footer>
        {task.archived ? (
          <button className="primary" onClick={archive}>
            <ArrowCounterClockwise />
            Restore to Backlog
          </button>
        ) : task.stage === "Done" ? (
          <button className="primary" onClick={() => move("In Progress")}>
            <ArrowCounterClockwise />
            Reopen task
          </button>
        ) : (
          <>
            {task.stage === "Backlog" && (
              <button className="secondary" onClick={() => move("Ready")}>
                Mark ready
              </button>
            )}
            {task.stage === "In Progress" && (
              <button className="secondary" onClick={() => move("Testing")}>
                Move to Testing
                <ArrowRight />
              </button>
            )}
            {task.stage === "Testing" && (
              <button className="secondary" onClick={() => move("In Progress")}>
                Back to work
              </button>
            )}
            {focused ? (
              <button
                className={task.stage === "Testing" ? "secondary" : "primary"}
                onClick={() => open("pause")}
              >
                <Pause weight="fill" />
                Pause task
              </button>
            ) : eligible(task.stage) ? (
              <button className={task.stage === "Testing" ? "secondary" : "primary"} onClick={resume}>
                <Play weight="fill" />
                Resume task
              </button>
            ) : (
              <button className="primary" onClick={() => move("In Progress")}>
                <Play weight="fill" />
                Start task
              </button>
            )}
            {task.stage === "Testing" && (
              <button className="primary" onClick={() => move("Done")}>
                <Check />
                Mark done
              </button>
            )}
          </>
        )}
      </footer>
    </div>
  );
}
