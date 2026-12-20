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

// Check parsed cells, after delimiter and quote handling, before projecting
// onto mapped columns. Exports sometimes pad a row with empty cells.
// #141 (task bg1): `countEmptyCells` counts those too, for exports that
// write every row at the header's width (the payment apps), where a split
// in a row ending in empty columns pushes only an empty cell out.
export function csvWidthProblem(
  rows: string[][],
  originalLines?: readonly number[],
  {
    countEmptyCells = false,
    countMissingCells = false,
  }: { countEmptyCells?: boolean; countMissingCells?: boolean } = {}
): string | null {
  const width = rows[0]?.length ?? 0;
  const problems: string[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (
      (countMissingCells ? row.length === width : row.length <= width) ||
      (!countEmptyCells && !row.slice(width).some((cell) => cell.trim()))
    )
      continue;
    const line = originalLines?.[i - 1] ?? csvLineIndex(row, i) + 1;
    problems.push(
      row.length < width
        ? `row ${line}, column ${width} or earlier: expected ${width} cells, found ${row.length} (dòng ${line}, cột ${width} hoặc cột trước đó: cần ${width} ô, có ${row.length} ô)`
        : `row ${line}: expected ${width} cells, found ${row.length} (dòng ${line}: cần ${width} ô, có ${row.length} ô)`
    );
  }
  if (!problems.length) return null;
  const wayOut =
    countMissingCells && rows.some((row, i) => i > 0 && row.length < width)
      ? 'Compare each cell with its header, check the delimiter, and quote fields containing it with double quotes. Chưa nhập dữ liệu. Hãy đối chiếu từng ô với tiêu đề cột, kiểm tra dấu phân cách và đặt các ô chứa dấu này trong dấu ngoặc kép.'
      : 'If the header lacks columns, check the delimiter. Quote fields containing the delimiter with double quotes. Chưa nhập dữ liệu. Hãy kiểm tra dấu phân cách và đặt các ô chứa dấu này trong dấu ngoặc kép.';
  return `CSV ${problems.join('; ')}. Nothing was imported. ${wayOut}`;
}
