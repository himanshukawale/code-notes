import * as vscode from 'vscode';
import { NoteManager } from './noteManager';

/**
 * Purely visual indicator (gutter icon + subtle line highlight) that a line
 * has a note. Reading and managing the note itself happens through the
 * CodeLens above the line (see codeLens.ts) — decoration hoverMessage only
 * fires over the text content a decoration's range covers, not over the
 * gutter icon, so it can't be used to show note content "on the icon."
 */
export class DecorationController implements vscode.Disposable {
  private anchoredType: vscode.TextEditorDecorationType;
  private unanchoredType: vscode.TextEditorDecorationType;
  private disposables: vscode.Disposable[] = [];

  constructor(private context: vscode.ExtensionContext, private manager: NoteManager) {
    this.anchoredType = this.buildAnchoredType();
    this.unanchoredType = this.buildUnanchoredType();

    this.disposables.push(
      manager.onDidChangeNotes(() => this.refreshAll()),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor) this.refresh(editor);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('codeNotes')) {
          this.anchoredType.dispose();
          this.unanchoredType.dispose();
          this.anchoredType = this.buildAnchoredType();
          this.unanchoredType = this.buildUnanchoredType();
          this.refreshAll();
        }
      }),
    );
  }

  private buildAnchoredType(): vscode.TextEditorDecorationType {
    const config = vscode.workspace.getConfiguration('codeNotes');
    const showGutter = config.get<boolean>('gutterIcon', true);
    const showHighlight = config.get<boolean>('highlightLine', true);
    return vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      gutterIconPath: showGutter ? this.context.asAbsolutePath('media/note.svg') : undefined,
      gutterIconSize: 'contain',
      backgroundColor: showHighlight ? new vscode.ThemeColor('editor.findMatchHighlightBackground') : undefined,
      overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground'),
      overviewRulerLane: vscode.OverviewRulerLane.Center,
    });
  }

  private buildUnanchoredType(): vscode.TextEditorDecorationType {
    const config = vscode.workspace.getConfiguration('codeNotes');
    const showGutter = config.get<boolean>('gutterIcon', true);
    return vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      gutterIconPath: showGutter ? this.context.asAbsolutePath('media/note-unanchored.svg') : undefined,
      gutterIconSize: 'contain',
    });
  }

  dispose(): void {
    this.anchoredType.dispose();
    this.unanchoredType.dispose();
    this.disposables.forEach((d) => d.dispose());
  }

  refreshAll(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      this.refresh(editor);
    }
  }

  refresh(editor: vscode.TextEditor): void {
    const notes = this.manager.getNotesForDocument(editor.document);
    const anchored: vscode.Range[] = [];
    const unanchored: vscode.Range[] = [];

    for (const note of notes) {
      const line = Math.min(note.anchor.line, editor.document.lineCount - 1);
      if (line < 0) continue;
      const range = editor.document.lineAt(line).range;
      (note.unanchored ? unanchored : anchored).push(range);
    }

    editor.setDecorations(this.anchoredType, anchored);
    editor.setDecorations(this.unanchoredType, unanchored);
  }
}
