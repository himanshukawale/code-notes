import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { Note } from './types';
import { NoteStorage } from './storage';
import { buildAnchor, resolveAnchor } from './anchoring';

export class NoteManager implements vscode.Disposable {
  private storage: NoteStorage;
  private _onDidChangeNotes = new vscode.EventEmitter<void>();
  readonly onDidChangeNotes = this._onDidChangeNotes.event;

  constructor(_context: vscode.ExtensionContext, storage: NoteStorage) {
    this.storage = storage;
  }

  dispose(): void {
    this._onDidChangeNotes.dispose();
  }

  relativePath(uri: vscode.Uri): string {
    // Prefixes with the workspace folder name in multi-root workspaces, so
    // notes in same-named files under different folders don't collide.
    return vscode.workspace.asRelativePath(uri, true).split('\\').join('/');
  }

  getAllNotes(): Note[] {
    return this.storage.getAll();
  }

  getNotesForDocument(document: vscode.TextDocument): Note[] {
    return this.storage.getForFile(this.relativePath(document.uri));
  }

  getNoteAtLine(document: vscode.TextDocument, line: number): Note | undefined {
    return this.getNotesForDocument(document).find((n) => n.anchor.line === line);
  }

  async addNote(document: vscode.TextDocument, line: number, text: string): Promise<void> {
    const note: Note = {
      id: crypto.randomUUID(),
      filePath: this.relativePath(document.uri),
      anchor: buildAnchor(document, line),
      text,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await this.storage.upsert(note);
    this._onDidChangeNotes.fire();
  }

  async editNote(note: Note, text: string): Promise<void> {
    note.text = text;
    note.updatedAt = Date.now();
    await this.storage.upsert(note);
    this._onDidChangeNotes.fire();
  }

  async deleteNote(id: string): Promise<void> {
    await this.storage.delete(id);
    this._onDidChangeNotes.fire();
  }

  /** Re-inserts a previously deleted note as-is (used for the delete "Undo" action). */
  async restoreNote(note: Note): Promise<void> {
    await this.storage.upsert(note);
    this._onDidChangeNotes.fire();
  }

  /** Resolves a note's stored (workspace-relative or absolute) file path back to a URI. */
  resolveUri(note: Note): vscode.Uri | undefined {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return vscode.Uri.file(note.filePath);
    }
    if (folders.length === 1) {
      return vscode.Uri.joinPath(folders[0].uri, note.filePath);
    }
    const [folderName, ...rest] = note.filePath.split('/');
    const folder = folders.find((f) => f.name === folderName);
    return folder ? vscode.Uri.joinPath(folder.uri, rest.join('/')) : undefined;
  }

  async handleRename(oldUri: vscode.Uri, newUri: vscode.Uri): Promise<void> {
    await this.storage.renameFile(this.relativePath(oldUri), this.relativePath(newUri));
    this._onDidChangeNotes.fire();
  }

  /** Shifts note line numbers live as the user types, without ever touching the file itself. */
  handleDocumentChange(event: vscode.TextDocumentChangeEvent): void {
    const filePath = this.relativePath(event.document.uri);
    const notes = this.storage.getForFile(filePath);
    if (notes.length === 0) return;

    let dirty = false;
    for (const change of event.contentChanges) {
      const startLine = change.range.start.line;
      const endLine = change.range.end.line;
      const insertedLines = change.text.split('\n').length - 1;
      const removedLines = endLine - startLine;
      const delta = insertedLines - removedLines;
      if (delta === 0) continue;

      for (const note of notes) {
        if (note.anchor.line > endLine) {
          note.anchor.line += delta;
          dirty = true;
        } else if (note.anchor.line >= startLine && note.anchor.line <= endLine && removedLines > 0) {
          // The anchored line itself may have been edited away; cold re-anchoring
          // (resolveAnchor) will confirm or relocate it the next time it's checked.
          note.unanchored = true;
          dirty = true;
        }
      }
    }

    if (dirty) {
      this.storage.scheduleFlush();
      this._onDidChangeNotes.fire();
    }
  }

  /**
   * Re-locates every note in a document against its current content. Used on
   * open and after external edits (git pull, checkout, format-on-save from
   * another tool) where line drift wasn't observed live.
   */
  reanchorDocument(document: vscode.TextDocument): void {
    const notes = this.getNotesForDocument(document);
    if (notes.length === 0) return;

    let dirty = false;
    for (const note of notes) {
      const resolved = resolveAnchor(document, note.anchor);
      if (resolved === undefined) {
        if (!note.unanchored) dirty = true;
        note.unanchored = true;
      } else {
        if (note.anchor.line !== resolved || note.unanchored) dirty = true;
        note.anchor.line = resolved;
        note.unanchored = false;
      }
    }

    if (dirty) {
      this.storage.scheduleFlush();
      this._onDidChangeNotes.fire();
    }
  }
}
