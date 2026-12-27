import {
  workspace,
  type Change,
  type Edit,
  type Fields,
  type Finish,
  type Task,
  type Version,
} from "./client";
import { noteFields, sameFields } from "./view";

type Request = { change: Change; edit: Edit };

// The modal owns the workspace revision until it closes. Only one IPC write
// can be outstanding. If its reply is lost, replay that exact request first.
export class NoteSession {
  private token = "";
  private sequence = 0;
  private version: Version;
  private persisted: Fields;
  private target: Fields;
  private draft?: Request & { fields: Fields; rejected?: boolean };
  private writing?: Promise<void>;
  private final?: Request & { finish: Finish };
  private closeRequested = false;
  private close?: () => void;
  readonly task: Task;

  private constructor(version: Version, task: Task) {
    this.version = version;
    this.task = task;
    this.persisted = this.target = noteFields(task);
  }

  static async open(version: Version, task: Task) {
    const session = new NoteSession(version, task);
    session.token = await workspace.beginNote(version, task.id, () => {
      if (session.close) session.close();
      else session.closeRequested = true;
    });
    return session;
  }

  onClose(callback: () => void) {
    this.close = callback;
    if (this.closeRequested) {
      this.closeRequested = false;
      callback();
    }
    return () => {
      this.close = undefined;
    };
  }

  private request(): Request {
    return {
      change: { version: this.version, operationId: crypto.randomUUID() },
      edit: { id: this.task.id, token: this.token, sequence: ++this.sequence },
    };
  }

  private async drain() {
    while (this.draft || !sameFields(this.target, this.persisted)) {
      if (this.draft?.rejected && !sameFields(this.target, this.draft.fields)) {
        this.draft = undefined;
        continue;
      }
      this.draft ??= { ...this.request(), fields: this.target };
      const pending = this.draft;
      try {
        this.version = await workspace.draft(pending.change, pending.edit, pending.fields);
      } catch (reason) {
        // A rejected transaction is safe to supersede. An unknown transport
        // failure must keep the exact operation ID for replay.
        pending.rejected = reason === "busy" || reason === "full" || reason === "invalidNote";
        throw reason;
      }
      this.persisted = pending.fields;
      this.draft = undefined;
    }
  }

  async flush(fields: Fields) {
    this.target = fields;
    while (this.writing || this.draft || !sameFields(this.target, this.persisted)) {
      this.writing ??= this.drain().finally(() => {
        this.writing = undefined;
      });
      await this.writing;
    }
  }

  async finish(finish: Finish, fields: Fields) {
    await this.writing;
    if (finish.type === "leave") await this.flush(fields);
    else if (this.draft && !this.draft.rejected) await this.flush(this.draft.fields);
    if (
      !this.final ||
      JSON.stringify(this.final.finish) !== JSON.stringify(finish) ||
      this.final.change.version !== this.version
    ) {
      this.final = { ...this.request(), finish };
    }
    return workspace.finish(this.final.change, this.final.edit, this.final.finish);
  }
}
