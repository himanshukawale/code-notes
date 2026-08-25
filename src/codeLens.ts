import * as vscode from 'vscode';
import { NoteManager } from './noteManager';

/**
 * Shows each note as a small, always-visible action line directly above its
 * code line: a text preview plus Edit/Delete links. This exists because the
 * stable VS Code API has no click or reliable hover event for gutter/glyph
 * margin icons on extension-defined decorations — CodeLens is the supported
 * mechanism for inline, clickable annotations tied to a line.
 */
export class NoteCodeLensProvider implements vscode.CodeLensProvider {
  private _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;

  constructor(private manager: NoteManager) {
    manager.onDidChangeNotes(() => this._onDidChangeCodeLenses.fire());
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const enabled = vscode.workspace.getConfiguration('codeNotes').get<boolean>('showCodeLens', true);
    if (!enabled) return [];

    const lenses: vscode.CodeLens[] = [];
    for (const note of this.manager.getNotesForDocument(document)) {
      const line = Math.min(Math.max(note.anchor.line, 0), document.lineCount - 1);
      const range = document.lineAt(line).range;

      const preview = note.text.length > 80 ? `${note.text.slice(0, 80)}…` : note.text;
      const label = note.unanchored ? `⚠ Note (unanchored): ${preview}` : `📝 ${preview}`;

      lenses.push(new vscode.CodeLens(range, { title: label, command: 'codeNotes.noop' }));
      lenses.push(
        new vscode.CodeLens(range, {
          title: 'Edit',
          command: 'codeNotes.editNoteById',
          arguments: [note.id],
        }),
      );
      lenses.push(
        new vscode.CodeLens(range, {
          title: 'Delete',
          command: 'codeNotes.deleteNoteById',
          arguments: [note.id],
        }),
      );
    }
    return lenses;
  }
}
