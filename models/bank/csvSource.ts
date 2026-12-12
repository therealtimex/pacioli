// Track physical lines without adding fields to the cells or serializing
// locations into import keys. Entries disappear with their parsed records.
const starts = new WeakMap<string[], number>();

export function recordCsvStart(cells: string[], lineIndex: number): void {
  starts.set(cells, lineIndex);
}

/** Zero-based line index. Hand-built grids have one line per record. */
export function csvLineIndex(cells: string[], recordIndex: number): number {
  return starts.get(cells) ?? recordIndex;
}
