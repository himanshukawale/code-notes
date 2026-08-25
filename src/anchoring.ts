import * as vscode from 'vscode';
import { NoteAnchor } from './types';

const SEARCH_WINDOW = 50;

export function buildAnchor(document: vscode.TextDocument, line: number): NoteAnchor {
  return {
    line,
    lineText: document.lineAt(line).text.trim(),
  };
}

/**
 * Finds the current line for a note whose anchor may have drifted (e.g. the
 * file was edited outside a live editing session, via git pull or an
 * external tool). Returns the resolved 0-based line, or undefined if the
 * anchored text can no longer be found nearby.
 */
export function resolveAnchor(document: vscode.TextDocument, anchor: NoteAnchor): number | undefined {
  const maxLine = document.lineCount - 1;
  const target = Math.min(Math.max(anchor.line, 0), maxLine);

  if (document.lineAt(target).text.trim() === anchor.lineText) {
    return target;
  }

  if (anchor.lineText.length === 0) {
    // Blank-line anchors are too ambiguous to search for; only trust an exact position match.
    return undefined;
  }

  for (let offset = 1; offset <= SEARCH_WINDOW; offset++) {
    const below = target + offset;
    const above = target - offset;
    if (below <= maxLine && document.lineAt(below).text.trim() === anchor.lineText) {
      return below;
    }
    if (above >= 0 && document.lineAt(above).text.trim() === anchor.lineText) {
      return above;
    }
  }

  return undefined;
}
