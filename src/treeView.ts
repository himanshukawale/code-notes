import * as vscode from 'vscode';
import { Note } from './types';
import { NoteManager } from './noteManager';

type TreeNode = FileGroupNode | NoteItemNode;

class FileGroupNode {
  readonly kind = 'file' as const;
  constructor(public readonly filePath: string, public readonly notes: Note[]) {}
}

class NoteItemNode {
  readonly kind = 'note' as const;
  constructor(public readonly note: Note) {}
}

export class NotesTreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private manager: NoteManager) {
    manager.onDidChangeNotes(() => this._onDidChangeTreeData.fire());
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element.kind === 'file') {
      const item = new vscode.TreeItem(element.filePath, vscode.TreeItemCollapsibleState.Expanded);
      item.iconPath = vscode.ThemeIcon.File;
      item.contextValue = 'file';
      item.description = `${element.notes.length} note${element.notes.length === 1 ? '' : 's'}`;
      return item;
    }

    const note = element.note;
    const firstLine = note.text.split('\n')[0];
    const label = firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine;
    const item = new vscode.TreeItem(label || '(empty note)', vscode.TreeItemCollapsibleState.None);
    item.description = note.unanchored ? `line ${note.anchor.line + 1} (unanchored)` : `line ${note.anchor.line + 1}`;
    item.tooltip = new vscode.MarkdownString(note.text);
    item.iconPath = new vscode.ThemeIcon(note.unanchored ? 'warning' : 'note');
    item.contextValue = 'note';
    item.command = {
      command: 'codeNotes.revealNote',
      title: 'Reveal Note',
      arguments: [note],
    };
    return item;
  }

  getChildren(element?: TreeNode): TreeNode[] {
    if (!element) {
      const byFile = new Map<string, Note[]>();
      for (const note of this.manager.getAllNotes()) {
        const list = byFile.get(note.filePath) ?? [];
        list.push(note);
        byFile.set(note.filePath, list);
      }
      return Array.from(byFile.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([filePath, notes]) => new FileGroupNode(filePath, notes));
    }

    if (element.kind === 'file') {
      return element.notes
        .slice()
        .sort((a, b) => a.anchor.line - b.anchor.line)
        .map((note) => new NoteItemNode(note));
    }

    return [];
  }
}
