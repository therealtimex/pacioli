import { copyFileName } from './companyCopy';
import { session } from './session';

/**
 * Save text as a file in the browser (the statements' CSV). The text comes
 * from the view (`format=csv`); nothing is fetched from anywhere else.
 *
 * ui r142 (lead): a CSV file starts with a UTF-8 BOM, so Excel reads its
 * Vietnamese and Polish words as UTF-8. Only the file gets it: what the
 * server answers (an agent reads it) and what the page builds stay as they
 * are.
 *
 * Issue 376: from a copy, the file's name begins with which copy it is.
 */
export function downloadText(
  text: string,
  fileName: string,
  type = 'text/csv'
) {
  const url = URL.createObjectURL(
    new Blob([fileText(text, type)], { type: `${type};charset=utf-8` })
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = copyFileName(session.companyCopy, fileName);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Save bytes as a file (a printed PDF); nothing is kept after the save.
 * `original`: a file somebody attached, given back as it came.
 */
export function downloadBytes(
  bytes: Uint8Array,
  fileName: string,
  type = 'application/pdf',
  original = false
) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = original
    ? fileName
    : copyFileName(session.companyCopy, fileName);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The file's text: a CSV with a UTF-8 BOM in front (once), else as it is. */
export function fileText(text: string, type = 'text/csv'): string {
  return type === 'text/csv' && !text.startsWith('\uFEFF')
    ? `\uFEFF${text}`
    : text;
}
