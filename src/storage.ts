import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { Note, NotesFile } from './types';

/**
 * Persists notes entirely under the extension's global storage directory
 * (outside any workspace folder), so notes can never end up in a git repo.
 * One JSON file per workspace, keyed by a hash of the workspace root URI.
 */
export class NoteStorage {
  private notes: Map<string, Note> = new Map();
  private fileUri: vscode.Uri;
  private dirUri: vscode.Uri;
  private loaded = false;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(context: vscode.ExtensionContext, workspaceKey: string) {
    const key = crypto.createHash('sha256').update(workspaceKey).digest('hex').slice(0, 16);
    this.dirUri = vscode.Uri.joinPath(context.globalStorageUri, 'notes');
    this.fileUri = vscode.Uri.joinPath(this.dirUri, `${key}.json`);
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await vscode.workspace.fs.readFile(this.fileUri);
      const parsed: NotesFile = JSON.parse(Buffer.from(raw).toString('utf8'));
      for (const note of parsed.notes) {
        this.notes.set(note.id, note);
      }
    } catch {
      // no notes file yet for this workspace
    }
  }

  getAll(): Note[] {
    return Array.from(this.notes.values());
  }

  getForFile(filePath: string): Note[] {
    return this.getAll().filter((n) => n.filePath === filePath);
  }

  get(id: string): Note | undefined {
    return this.notes.get(id);
  }

  async upsert(note: Note): Promise<void> {
    this.notes.set(note.id, note);
    await this.flushNow();
  }

  async delete(id: string): Promise<void> {
    this.notes.delete(id);
    await this.flushNow();
  }

  async renameFile(oldPath: string, newPath: string): Promise<void> {
    let changed = false;
    for (const note of this.notes.values()) {
      if (note.filePath === oldPath) {
        note.filePath = newPath;
        changed = true;
      }
    }
    if (changed) await this.flushNow();
  }

  /** Debounced write, used for high-frequency in-place edits (live line drift). */
  scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => {
      void this.flushNow();
    }, 400);
  }

  async flushNow(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    await vscode.workspace.fs.createDirectory(this.dirUri);
    const payload: NotesFile = { version: 1, notes: Array.from(this.notes.values()) };
    await vscode.workspace.fs.writeFile(this.fileUri, Buffer.from(JSON.stringify(payload, null, 2), 'utf8'));
  }
}
