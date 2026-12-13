/** A legal/GST/email row stays within its party block, including an unbroken ID. */
export function identifierRow(
  label: string,
  value: string,
  width: number,
  measure: (text: string) => number
): string[] {
  const full = `${label}: ${value}`.normalize('NFC');
  if (measure(full) <= width) return [full];
  const lines = [`${label}:`.normalize('NFC')];
  let line = '';
  for (const word of value.normalize('NFC').split(/\s+/u)) {
    if (!word) continue;
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) {
      line = next;
      continue;
    }
    if (line) {
      lines.push(line);
      line = '';
    }
    for (const char of Array.from(word)) {
      if (line && measure(line + char) > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}
