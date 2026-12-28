import type { ReactNode } from "react";
import type { Home, Project, Task, TaskAction } from "../workspace/client";
import type { DialogProps } from "./Dialog";

export interface ToolDialogProps extends DialogProps {
  save: (action: TaskAction, notice: string, after?: (home: Home) => void) => void;
  changed: () => void;
}
export type ToolDialog = (props: ToolDialogProps) => ReactNode;
export interface ProjectTools {
  project: Project;
  inspect: (task: Task) => void;
  openDialog: (render: ToolDialog) => void;
}

export function ToolFooter({
  dialog,
  label,
  disabled,
}: {
  dialog: DialogProps;
  label: string;
  disabled?: boolean;
}) {
  return (
    <>
      {dialog.error}
      <footer>
        <button type="button" className="subtle" disabled={dialog.busy} onClick={dialog.close}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={dialog.busy || disabled}>
          {label}
        </button>
      </footer>
    </>
  );
}
