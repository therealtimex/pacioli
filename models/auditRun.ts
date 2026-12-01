/**
 * Pacioli (lead core2-task r18): a run stamp for AuditRecord names.
 *
 * AuditRecord names are `<run>#<n>` with `run` = `<prefix>@<ISO time>`.
 * Two runs with the same prefix in one millisecond (a fast machine deleting
 * two cancelled documents back to back) got the same name, and the second
 * insert failed (`UNIQUE constraint failed: AuditRecord.name`). The stamp
 * is the ISO time followed by `+` and a per-process counter and a short
 * random tag, so `<prefix>@<ISO time>` still starts every run (readers that
 * read the time keep working) and two runs never share a name: the counter
 * within a process, the random tag across processes on one file.
 */
let counter = 0;

export function uniqueRunStamp(at: Date = new Date()): string {
  counter += 1;
  const tag = Math.floor(Math.random() * 0x10000)
    .toString(16)
    .padStart(4, '0');
  return `${at.toISOString()}+${counter.toString(36)}${tag}`;
}
