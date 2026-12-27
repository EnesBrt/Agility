import type { ReactNode } from "react";
import { useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { X } from "@phosphor-icons/react";
import type { Preview, Project, ProjectInput } from "../workspace/client";

export interface DialogProps {
  busy: boolean;
  error: ReactNode;
  close: () => void;
}

export function Sheet({
  title,
  close,
  busy,
  children,
}: DialogProps & { title: string; children: ReactNode }) {
  return (
    <ModalOverlay
      className="overlay"
      isOpen
      isDismissable={!busy}
      isKeyboardDismissDisabled={busy}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <Modal className="modal">
        <Dialog className="sheet" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" aria-label="Close" className="icon" onClick={close} disabled={busy}>
              <X />
            </button>
          </header>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function ProjectDialog({
  project,
  save,
  ...dialog
}: DialogProps & {
  project?: Project;
  save: (input: ProjectInput) => void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [goal, setGoal] = useState(project?.goal ?? "");
  const [invalid, setInvalid] = useState(false);
  const label = project ? "Save changes" : "Create project";
  return (
    <Sheet {...dialog} title={project ? "Edit project" : "New project"}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) {
            setInvalid(true);
            event.currentTarget.querySelector("input")?.focus();
            return;
          }
          save({ id: project?.id, name: name.trim(), goal: goal.trim() });
        }}
      >
        <label>
          Project name
          <input
            autoFocus
            required
            value={name}
            disabled={dialog.busy}
            placeholder="Project name"
            aria-invalid={invalid}
            aria-describedby={invalid ? "invalid-name" : undefined}
            onChange={(event) => {
              setInvalid(false);
              setName(event.target.value);
            }}
          />
        </label>
        {invalid && (
          <p role="alert" id="invalid-name">
            Enter a project name.
          </p>
        )}
        <label>
          <span>
            Goal <small>(optional)</small>
          </span>
          <textarea
            rows={3}
            value={goal}
            disabled={dialog.busy}
            placeholder="What do you want to achieve?"
            onChange={(event) => setGoal(event.target.value)}
          />
        </label>
        {dialog.error}
        <footer>
          <button type="button" className="secondary" disabled={dialog.busy} onClick={dialog.close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={dialog.busy}>
            {dialog.busy ? "Saving…" : label}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

export function RestoreDialog({
  preview,
  current,
  restore,
  ...dialog
}: DialogProps & {
  preview: Preview;
  current: number | null;
  restore: () => void;
}) {
  const date = new Date(preview.capturedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <Sheet {...dialog} title={current === null ? "Recover workspace?" : "Replace workspace?"}>
      <p>
        Backup from <strong>{date}</strong>
      </p>
      <dl className="summary">
        {current !== null && (
          <>
            <dt>Current projects</dt>
            <dd>{current}</dd>
          </>
        )}
        <dt>Projects in backup</dt>
        <dd>
          {preview.projects} ({preview.archivedProjects} archived)
        </dd>
        <dt>Tasks in backup</dt>
        <dd>
          {preview.tasks} ({preview.archivedTasks} archived)
        </dd>
      </dl>
      {current !== null && preview.projects === 0 && (
        <p>
          <strong>This backup is empty. Restoring it will remove all current projects.</strong>
        </p>
      )}
      <p>
        {current === null
          ? "Agility will use this backup to recreate the missing workspace on this computer."
          : "Agility will replace the whole workspace and keep a recovery copy in Settings. Your appearance stays the same."}
      </p>
      {dialog.error}
      <footer>
        <button autoFocus className="secondary" disabled={dialog.busy} onClick={dialog.close}>
          Cancel
        </button>
        <button className="primary" disabled={dialog.busy} onClick={restore}>
          {dialog.busy ? "Working…" : current === null ? "Recover workspace" : "Replace workspace"}
        </button>
      </footer>
    </Sheet>
  );
}
