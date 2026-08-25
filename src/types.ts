export interface NoteAnchor {
  /** 0-based line number, last known position */
  line: number;
  /** trimmed text of the anchored line, used to re-locate the note if it drifts */
  lineText: string;
}

export interface Note {
  id: string;
  /** path relative to the workspace root, posix separators */
  filePath: string;
  anchor: NoteAnchor;
  text: string;
  createdAt: number;
  updatedAt: number;
  /** set when the stored anchor no longer matches file content and re-anchoring failed */
  unanchored?: boolean;
}

export interface NotesFile {
  version: 1;
  notes: Note[];
}
