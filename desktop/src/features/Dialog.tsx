import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { X } from "@phosphor-icons/react";
import type { Project, ProjectInput } from "../workspace/client";

const starter = ["Run the tests", "Try the change manually", "Review the diff"];

export interface DialogProps {
  busy: boolean;
  error: ReactNode;
  close: () => void;
}

// WebKit can focus a partially visible field without accounting for the
// sticky action row. Keep the field and its focus ring above that row.
function revealField(field: HTMLElement) {
  if (!field.matches("input, textarea, select, button") || field.closest("footer")) return;
  const modal = field.closest<HTMLElement>(".modal");
  const footer = modal?.querySelector("footer");
  if (!modal || !footer) return;
  queueMicrotask(() => {
    if (document.activeElement !== field || !footer.isConnected) return;
    const top = modal.getBoundingClientRect().top + 8;
    const bottom = footer.getBoundingClientRect().top - 8;
    const bounds = field.getBoundingClientRect();
    if (bounds.top < top) modal.scrollTop += bounds.top - top;
    else if (bounds.bottom > bottom) modal.scrollTop += Math.min(bounds.top - top, bounds.bottom - bottom);
  });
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
          <div onFocusCapture={(event) => revealField(event.target)}>{children}</div>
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
  const definitionField = useRef<HTMLTextAreaElement>(null);
  const [checks, setChecks] = useState(project?.definition.join("\n") ?? "");
  const [duplicate, setDuplicate] = useState(false);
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
          const definition = checks
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
          if (new Set(definition).size !== definition.length) {
            setDuplicate(true);
            definitionField.current?.focus();
            return;
          }
          save({
            id: project?.id,
            name: name.trim(),
            goal: goal.trim(),
            ...(definition.length || project?.definition.length ? { definition } : {}),
          });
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
        <div className="definition-field">
          <div>
            <label htmlFor="definition">
              Definition of Done <small>(optional)</small>
            </label>
            {!checks.trim() && (
              <button
                type="button"
                className="text-action"
                disabled={dialog.busy}
                onClick={() => {
                  setChecks(starter.join("\n"));
                  definitionField.current?.focus();
                }}
              >
                Use starter checks
              </button>
            )}
          </div>
          <textarea
            id="definition"
            ref={definitionField}
            rows={3}
            value={checks}
            disabled={dialog.busy}
            placeholder="One check per line"
            aria-invalid={duplicate}
            aria-describedby={duplicate ? "duplicate-check" : "definition-hint"}
            onChange={(event) => {
              setDuplicate(false);
              setChecks(event.target.value);
            }}
          />
          {duplicate ? (
            <p role="alert" id="duplicate-check">
              Give each check a different name.
            </p>
          ) : (
            <p className="hint" id="definition-hint">
              Enter one check per line. Tasks keep the list they started with.
            </p>
          )}
        </div>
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
