/**
 * Issue 241 (spec 06, check 1): a pack's equality, as a verifier checks it.
 *
 * - every source line: repeating its `source` call through invokeAgentTool
 *   gives exactly its `value` at `path`, and its `detail` at `detailPath`;
 * - every derived line: its op recomputed from its input lines (in pesa,
 *   not the pack's own arithmetic) gives its value;
 * - every unavailable line has its reason's field (issue, code or fact),
 *   and a REFUSED line with a source refuses with that code again (or,
 *   with a path, answers with that code there);
 * - no line lacks a source, a formula or a reason; every id the sections,
 *   decisions and unknowns name exists; every unavailable line is in the
 *   unknowns, and every quoted unknown is its source's text.
 *
 * Kept apart from the engine on purpose: its own path reader and sums (it
 * shares only the line types).
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import type { Test } from 'tape';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import type {
  DerivedLine,
  Line,
  SourceLine,
  UnavailableLine,
  Words,
} from '../packs/lines';

export interface PackShape {
  lines: Line[];
  sections?: { id: string; lines: string[] }[];
  decisions?: { rule: string; lines: string[] }[];
  unknowns?: {
    from: string;
    line?: string;
    source?: { tool: string; input: Record<string, unknown>; path: string };
    code?: string;
    quote?: string;
    sentence: Words;
  }[];
}

type Called = { ok: true; result: unknown } | { ok: false; code: string };

function at(root: unknown, path: string): unknown {
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let x: unknown = root;
  for (const p of parts) {
    if (x === null || typeof x !== 'object') return undefined;
    x = (x as Record<string, unknown>)[p];
  }
  return x;
}

async function call(fyo: Fyo, tool: string, input: unknown): Promise<Called> {
  try {
    return {
      ok: true,
      result: (await invokeAgentTool(fyo, tool, input)).result,
    };
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    const d = e.details ?? {};
    const code = [d.sourceCode, d.reason].find((x) => typeof x === 'string');
    return { ok: false, code: (code as string | undefined) ?? e.code };
  }
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function unavailableProblem(l: UnavailableLine): string | null {
  const need = {
    NOT_BUILT: l.issue,
    REFUSED: l.code,
    UNKNOWN: l.fact,
    NOT_IN_COPY: 'none needed',
  }[l.reason];
  if (need === undefined) return `${l.id}: ${l.reason} without its field`;
  return null;
}

function recompute(
  fyo: Fyo,
  l: DerivedLine,
  ins: (SourceLine | DerivedLine)[]
): { value: string; chosen?: string } | string {
  const p: Money[] = ins.map((x) => fyo.pesa(String(x.value)));
  switch (l.formula.op) {
    case 'sum':
      return { value: p.reduce((a, b) => a.add(b), fyo.pesa(0)).toString() };
    case 'difference':
      return {
        value: p
          .slice(1)
          .reduce((a, b) => a.sub(b), p[0])
          .toString(),
      };
    case 'count':
      return { value: String(ins.length) };
    case 'minEarliest': {
      let i = 0;
      p.forEach((x, k) => {
        if (x.lt(p[i])) i = k;
      });
      return { value: String(ins[i].value), chosen: ins[i].id };
    }
    case 'product':
      return { value: p[0].mul(p[1]).toString() };
    case 'ratio':
    case 'quotient':
    case 'percent': {
      const places =
        l.formula.op === 'ratio'
          ? 6
          : l.formula.op === 'percent'
          ? 1
          : l.formula.places ?? 2;
      if (p[1].isZero()) return 'a zero divisor';
      const top = l.formula.op === 'percent' ? p[0].mul(100) : p[0];
      return {
        value: roundHalfAwayFromZero(top.div(p[1]), places)
          .round(places)
          .toString(),
      };
    }
    case 'pairedMin': {
      const paid = p[1].neg();
      const m = p[0].lt(paid) ? p[0] : paid;
      return { value: (m.isPositive() ? m : fyo.pesa(0)).toString() };
    }
    default:
      return `op ${String(l.formula.op)}`;
  }
}

/** Fails `t` on each problem; returns how many lines it checked. */
export async function checkEquality(
  t: Test,
  fyo: Fyo,
  pack: PackShape,
  label: string
): Promise<number> {
  const problems: string[] = [];
  const byId = new Map<string, Line>(pack.lines.map((l) => [l.id, l]));
  const answers = new Map<string, Promise<Called>>();
  const answer = (tool: string, input: unknown) => {
    const k = `${tool} ${JSON.stringify(input)}`;
    let p = answers.get(k);
    if (!p) {
      p = call(fyo, tool, input);
      answers.set(k, p);
    }
    return p;
  };

  for (const l of pack.lines) {
    if (!l.sentence?.en || !l.sentence?.vi) problems.push(`${l.id}: no words`);
    if (l.status === 'unavailable') {
      const p = unavailableProblem(l);
      if (p) problems.push(p);
      if (l.reason === 'REFUSED' && l.source?.path) {
        // The source answers, with the refusal's code inside its answer.
        const r = await answer(l.source.tool, l.source.input);
        const code = r.ok ? at(r.result, l.source.path) : r.code;
        if (!r.ok || code !== l.code)
          problems.push(
            `${l.id}: ${l.source.tool} now gives ${
              r.ok ? String(code) : r.code
            } at ${l.source.path}, not ${String(l.code)}`
          );
      } else if (l.reason === 'REFUSED' && l.source) {
        const r = await answer(l.source.tool, l.source.input);
        if (r.ok || r.code !== l.code)
          problems.push(
            `${l.id}: ${l.source.tool} now gives ${
              r.ok ? 'an answer' : r.code
            }, not ${String(l.code)}`
          );
      }
      continue;
    }
    if (l.kind === 'source') {
      if (!l.source?.tool || !l.source.path) {
        problems.push(`${l.id}: no source`);
        continue;
      }
      const r = await answer(l.source.tool, l.source.input);
      if (!r.ok) {
        problems.push(`${l.id}: ${l.source.tool} refused ${r.code}`);
        continue;
      }
      const got = at(r.result, l.source.path);
      if (!same(got, l.value))
        problems.push(
          `${l.id}: ${JSON.stringify(l.value)} ≠ ${l.source.tool} ${
            l.source.path
          } ${JSON.stringify(got)}`
        );
      if (l.detail) {
        const d = at(r.result, l.source.detailPath ?? '') as
          | Record<string, unknown>
          | undefined;
        for (const [k, v] of Object.entries(l.detail))
          if (!same(d?.[k], v))
            problems.push(
              `${l.id}: detail ${k} ${JSON.stringify(v)} ≠ ${JSON.stringify(
                d?.[k]
              )}`
            );
      }
      continue;
    }
    if (!l.formula?.op || !l.formula.sentence?.en || !Array.isArray(l.inputs)) {
      problems.push(`${l.id}: no formula`);
      continue;
    }
    const ins = l.inputs.map((id) => byId.get(id));
    const ok = ins.filter(
      (x): x is SourceLine | DerivedLine => x?.status === 'available'
    );
    if (ok.length !== ins.length) {
      problems.push(`${l.id}: an input is missing or unavailable`);
      continue;
    }
    const r = recompute(fyo, l, ok);
    if (typeof r === 'string') {
      problems.push(`${l.id}: ${r}`);
      continue;
    }
    const equal =
      l.formula.op === 'count'
        ? r.value === l.value
        : fyo.pesa(r.value).eq(fyo.pesa(String(l.value)));
    if (!equal) problems.push(`${l.id}: ${l.value} ≠ recomputed ${r.value}`);
    if (r.chosen !== undefined && r.chosen !== l.chosen)
      problems.push(`${l.id}: chose ${String(l.chosen)}, not ${r.chosen}`);
  }

  for (const s of pack.sections ?? [])
    for (const id of s.lines)
      if (!byId.has(id)) problems.push(`section ${s.id}: no line ${id}`);
  for (const d of pack.decisions ?? [])
    for (const id of d.lines)
      if (!byId.has(id)) problems.push(`${d.rule}: no line ${id}`);
  const unknownLines = new Set(
    (pack.unknowns ?? []).filter((u) => u.from === 'line').map((u) => u.line)
  );
  for (const l of pack.lines)
    if (l.status === 'unavailable' && !unknownLines.has(l.id))
      problems.push(`${l.id}: unavailable but not in the unknowns`);
  for (const u of pack.unknowns ?? []) {
    if (u.from !== 'source' || !u.source) continue;
    const r = await answer(u.source.tool, u.source.input);
    const text = r.ok ? at(r.result, u.source.path) : undefined;
    // A code said in words is given beside them, equal to the source's.
    if (u.quote !== undefined) {
      // Said in the owner's words, the source's text beside them.
      if (text !== u.quote)
        problems.push(
          `unknown ${u.source.tool} ${u.source.path}: quote ${JSON.stringify(
            u.quote
          )} is not ${JSON.stringify(text)}`
        );
    } else if (u.code !== undefined) {
      if (text !== u.code)
        problems.push(
          `unknown ${u.source.tool} ${u.source.path}: code ${JSON.stringify(
            u.code
          )} is not ${JSON.stringify(text)}`
        );
    } else if (typeof text !== 'string' || !u.sentence.en.includes(text))
      problems.push(
        `unknown ${u.source.tool} ${u.source.path}: ${JSON.stringify(
          u.sentence.en
        )} does not quote ${JSON.stringify(text)}`
      );
  }

  t.deepEqual(
    problems,
    [],
    `${label}: equality over ${pack.lines.length} lines (check 1)`
  );
  return pack.lines.length;
}
