import * as vscode from 'vscode';
import { Note } from './types';
import { NoteStorage } from './storage';
import { NoteManager } from './noteManager';
import { DecorationController } from './decorations';
import { NoteCodeLensProvider } from './codeLens';
import { NotesTreeProvider } from './treeView';

function computeWorkspaceKey(): string {
  if (vscode.workspace.workspaceFile) {
    return vscode.workspace.workspaceFile.toString();
  }
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    return folders
      .map((f) => f.uri.toString())
      .sort()
      .join('|');
  }
  return 'no-workspace';
}

async function addNoteCommand(manager: NoteManager): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  const line = editor.selection.active.line;
  const existing = manager.getNoteAtLine(editor.document, line);

  const value = await vscode.window.showInputBox({
    prompt: existing
      ? 'Edit note for this line (stored locally only — never saved to the file or git)'
      : 'Add a note for this line (stored locally only — never saved to the file or git)',
    value: existing?.text ?? '',
    placeHolder: 'Note text…',
  });
  if (value === undefined) return; // cancelled

  if (value.trim() === '') {
    if (existing) await manager.deleteNote(existing.id);
    return;
  }

  if (existing) {
    await manager.editNote(existing, value);
  } else {
    await manager.addNote(editor.document, line, value);
  }
}

async function manageNoteAtLineCommand(manager: NoteManager): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  const line = editor.selection.active.line;
  const existing = manager.getNoteAtLine(editor.document, line);

  if (!existing) {
    await addNoteCommand(manager);
    return;
  }

  const choice = await vscode.window.showQuickPick(['Edit', 'Delete'], {
    placeHolder: existing.text,
  });
  if (choice === 'Edit') {
    await addNoteCommand(manager);
  } else if (choice === 'Delete') {
    await deleteNoteCommand(manager, existing);
  }
}

async function editNoteCommand(manager: NoteManager, arg?: Note): Promise<void> {
  let note = arg;
  if (!note) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    note = manager.getNoteAtLine(editor.document, editor.selection.active.line);
  }
  if (!note) {
    void vscode.window.showInformationMessage('No note on this line.');
    return;
  }

  const value = await vscode.window.showInputBox({ value: note.text, prompt: 'Edit note' });
  if (value === undefined) return;

  if (value.trim() === '') {
    await manager.deleteNote(note.id);
  } else {
    await manager.editNote(note, value);
  }
}

async function deleteNoteCommand(manager: NoteManager, arg?: Note): Promise<void> {
  let note = arg;
  if (!note) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    note = manager.getNoteAtLine(editor.document, editor.selection.active.line);
  }
  if (!note) {
    void vscode.window.showInformationMessage('No note on this line.');
    return;
  }

  await manager.deleteNote(note.id);
  const undo = await vscode.window.showInformationMessage('Note deleted.', 'Undo');
  if (undo === 'Undo') {
    await manager.restoreNote(note);
  }
}

async function revealNoteCommand(manager: NoteManager, note: Note): Promise<void> {
  const uri = manager.resolveUri(note);
  if (!uri) {
    void vscode.window.showWarningMessage('Could not locate the workspace folder for this note.');
    return;
  }

  try {
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document);
    manager.reanchorDocument(document);

    const fresh = manager.getAllNotes().find((n) => n.id === note.id) ?? note;
    const line = Math.min(fresh.anchor.line, document.lineCount - 1);
    const range = document.lineAt(Math.max(line, 0)).range;
    editor.selection = new vscode.Selection(range.start, range.start);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
  } catch {
    void vscode.window.showWarningMessage('Could not open the file for this note — it may have been deleted or moved.');
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const storage = new NoteStorage(context, computeWorkspaceKey());
  await storage.load();

  const manager = new NoteManager(context, storage);
  const decorations = new DecorationController(context, manager);
  const treeProvider = new NotesTreeProvider(manager);
  const codeLensProvider = new NoteCodeLensProvider(manager);

  context.subscriptions.push(
    manager,
    decorations,
    vscode.window.registerTreeDataProvider('codeNotesView', treeProvider),
    vscode.languages.registerCodeLensProvider(
      [{ scheme: 'file' }, { scheme: 'untitled' }, { scheme: 'vscode-remote' }],
      codeLensProvider,
    ),
    vscode.workspace.onDidChangeTextDocument((e) => manager.handleDocumentChange(e)),
    vscode.workspace.onDidOpenTextDocument((doc) => manager.reanchorDocument(doc)),
    vscode.workspace.onDidSaveTextDocument((doc) => manager.reanchorDocument(doc)),
    vscode.workspace.onDidRenameFiles((e) => {
      for (const f of e.files) {
        void manager.handleRename(f.oldUri, f.newUri);
      }
    }),
    vscode.commands.registerCommand('codeNotes.addNote', () => addNoteCommand(manager)),
    vscode.commands.registerCommand('codeNotes.manageNoteAtLine', () => manageNoteAtLineCommand(manager)),
    vscode.commands.registerCommand('codeNotes.editNote', (arg?: Note) => editNoteCommand(manager, arg)),
    vscode.commands.registerCommand('codeNotes.deleteNote', (arg?: Note) => deleteNoteCommand(manager, arg)),
    vscode.commands.registerCommand('codeNotes.deleteNoteFromTree', (element: { note: Note }) =>
      deleteNoteCommand(manager, element.note),
    ),
    vscode.commands.registerCommand('codeNotes.revealNote', (note: Note) => revealNoteCommand(manager, note)),
    vscode.commands.registerCommand('codeNotes.editNoteById', (id: string) =>
      editNoteCommand(manager, manager.getAllNotes().find((n) => n.id === id)),
    ),
    vscode.commands.registerCommand('codeNotes.deleteNoteById', (id: string) =>
      deleteNoteCommand(manager, manager.getAllNotes().find((n) => n.id === id)),
    ),
    vscode.commands.registerCommand('codeNotes.refreshTree', () => treeProvider.refresh()),
    vscode.commands.registerCommand('codeNotes.noop', () => undefined),
  );

  for (const editor of vscode.window.visibleTextEditors) {
    manager.reanchorDocument(editor.document);
  }
  decorations.refreshAll();
}

export function deactivate(): void {
  // No cleanup needed beyond what's registered in context.subscriptions.
}
