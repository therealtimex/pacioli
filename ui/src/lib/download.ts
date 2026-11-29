/**
 * Save text as a file in the browser (the statements' CSV). The text comes
 * from the view (`format=csv`); nothing is fetched from anywhere else.
 */
export function downloadText(
  text: string,
  fileName: string,
  type = 'text/csv'
) {
  const url = URL.createObjectURL(
    new Blob([text], { type: `${type};charset=utf-8` })
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Save bytes as a file (a printed PDF); nothing is kept after the save. */
export function downloadBytes(
  bytes: Uint8Array,
  fileName: string,
  type = 'application/pdf'
) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
