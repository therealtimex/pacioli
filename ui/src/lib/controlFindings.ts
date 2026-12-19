/**
 * Issue 237: the words for an open control finding beside a document (a
 * possible duplicate bill or payment) on the approval pages. Information
 * only: approving stays the person's call, and nothing here is signed.
 */
import type { ControlFinding } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * One finding's sentence, naming the other documents, and the supplier
 * records when it spans more than one with the same tax ID.
 */
export function controlFindingLine(f: ControlFinding, t: T): string {
  const line = sentence(f, t);
  return f.suppliers?.length
    ? `${line} ${t('controlFindings.suppliers', {
        suppliers: f.suppliers.join(', '),
      })}`
    : line;
}

function sentence(f: ControlFinding, t: T): string {
  const others = f.others.join(', ');
  if (f.rule === 'DUPLICATE_PAYMENT')
    return t('controlFindings.payment', { others });
  if (f.strength === 'exact') {
    const what = (f.matchedBy ?? [])
      .map((k) => t(`controlFindings.by.${k}`))
      .join(t('controlFindings.andSeparator'));
    return t('controlFindings.billExact', { others, what });
  }
  return t('controlFindings.billLikely', { others });
}

/** A piece of a finding's sentence: words, or a document to link. */
export type FindingPart =
  | { text: string }
  | { doc: string; schemaName: string; glued: string };

/** The schema of a finding's other documents (all of one kind). */
export const othersSchema = (f: ControlFinding) =>
  f.rule === 'DUPLICATE_PAYMENT' ? 'Payment' : 'PurchaseInvoice';

/**
 * Product/UX 237 S3-1: the sentence in pieces, so the page can link each
 * other document. Punctuation right after a name goes with its link
 * (`glued`), so each side keeps a real space.
 */
export function controlFindingParts(f: ControlFinding, t: T): FindingPart[] {
  const mark = (i: number) => `\u0001${i}\u0002`;
  const line = controlFindingLine(
    { ...f, others: f.others.map((_, i) => mark(i)) },
    t
  );
  const out: FindingPart[] = [];
  const re = /\u0001(\d+)\u0002/g;
  let at = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    const rest = line.slice(m.index + m[0].length);
    const glued = /^[^\s\u0001]*/.exec(rest)?.[0] ?? '';
    out.push({
      doc: f.others[Number(m[1])],
      schemaName: othersSchema(f),
      glued,
    });
    at = m.index + m[0].length + glued.length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}
