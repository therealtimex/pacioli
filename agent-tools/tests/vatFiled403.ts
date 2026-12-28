/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: recording a filed VAT return as the page does, for the specs.
 * Amounts in million đồng.
 */
import { handleApprovalsRequest } from '../approverHttp';
import { vatFiledPage } from '../vat/setVatFiled';
import { company } from './carCompany381';
import { Any, TOKEN } from './vatCompany287';

const M = 1e6;
export type Company = Awaited<ReturnType<typeof company>>;

export const save = async (c: Company, vatFiled: Any, more: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        vatFiled,
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'test',
        ...more,
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;

/** From million đồng, whole. */
const dong = (v: number) => String(Math.round(v * M));

/** [40] and [43] of Pacioli's own, beside the figures typed. */
const shownFor = (page: Any, f: Record<string, number>) => {
  const net = Number(page.now.net) / M + (f['37'] ?? 0) - (f['38'] ?? 0);
  return {
    '40': dong(Math.max(net, 0) - (f['40b'] ?? 0)),
    '43': dong(Math.max(-net, 0) - (f['42'] ?? 0)),
  };
};

/** Files with these figures, as the page would. */
export const file = async (
  c: Company,
  period: string,
  f: Record<string, number>,
  more: Any = {}
) => {
  const page = (await vatFiledPage(c.fyo, period)) as Any;
  return save(c, {
    period,
    kind: 'first',
    filedOn: page.dueOn ?? page.today,
    figures: Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, dong(v)])
    ),
    ...(page.now ? { shown: shownFor(page, f) } : {}),
    ...more,
  });
};

export const customs = (c: Company, date: string, vat: number) =>
  c.entry(date, [
    ['1331', vat],
    ['1121', -vat],
    ['33312', -vat],
    ['33312', vat],
  ]);

export const pay = (c: Company, date: string, vat: number) =>
  c.entry(date, [
    ['33311', vat],
    ['1121', -vat],
  ]);

/**
 * Files, and says what [37] and [38] were for, as far as Pacioli has it, and
 * that the rest is something else. Filed again, first what it had before;
 * or with `first`, what the owner says is on it before all else.
 */
export const fileSaid = async (
  c: Company,
  period: string,
  f: Record<string, number>,
  more: Any = {}
) => {
  const page = (await vatFiledPage(c.fyo, period)) as Any;
  const { first, on: _, ...rest } = more;
  const of = more.kind === 'corrected' ? page.then : page.now;
  const before = more.kind && more.kind !== 'first' ? page.answers : {};
  const answers = more.on
    ? exactly(of, more.on)
    : inOrder(of, f, first ? {} : before, first);
  return file(c, period, f, { answers, ...rest });
};
/**
 * What was said before; one kind of thing that is exactly the rest; then what
 * no return has, and what can be, in the order of the page's list.
 */
export const inOrder = (
  of: Any,
  f: Record<string, number>,
  before: Any,
  first?: 'customs' | 'bills'
) => {
  const answers: Any = {};
  for (const [line, way] of [
    ['37', 'against'],
    ['38', 'favour'],
  ]) {
    let rest = Math.round((f[line] ?? 0) * M);
    if (line === '37') rest = Math.max(rest - Number(of?.car37 ?? 0), 0);
    if (!rest || !of) continue;
    const its = (of.canBe as Any[]).filter((x) => x.way === way);
    const had = new Map<Any, number>();
    const give = (x: Any, most: number) => {
      const vat = Math.min(rest, Math.max(most - (had.get(x) ?? 0), 0));
      if (vat) had.set(x, (had.get(x) ?? 0) + vat);
      rest -= vat;
    };
    for (const x of its) {
      const was = (before?.[line] ?? []).find(
        (p: Any) => p.of === x.of && p.period === x.period && p.way === way
      );
      if (was) give(x, Math.min(Number(was.vat), Number(x.most)));
    }
    const isCustoms = (x: Any) => !String(x.of).includes('/');
    if (first)
      its.sort(
        (x, y) =>
          (Number(isCustoms(y)) - Number(isCustoms(x))) *
          (first === 'customs' ? 1 : -1)
      );
    const exact = !first && its.find((x) => rest && Number(x.left) === rest);
    if (exact) give(exact, Number(exact.left));
    for (const x of its) give(x, Number(x.left));
    for (const x of its) give(x, Number(x.most));
    answers[line] = [...had].map(([x, vat]) => ({
      of: x.of,
      period: x.period,
      way,
      vat: String(vat),
    }));
    if (rest)
      answers[line].push({ of: 'else', period: '', way, vat: String(rest) });
  }
  return answers;
};

/** Just these: `imports`, `slips`, or the document of a period. */
const exactly = (of: Any, on: [what: string, vat: number][]) => {
  const parts = new Map<string, Any>();
  for (const [what, vat] of on) {
    if (!vat) continue;
    const x = of.canBe.find((y: Any) => y.of === what || y.period === what);
    const was = parts.get(x.of)?.vat ?? 0;
    parts.set(x.of, {
      ...{ of: x.of, period: x.period, way: x.way },
      vat: String(Number(was) + Math.round(vat * M)),
    });
  }
  const its = [...parts.values()];
  return its.length ? { [its[0].way === 'favour' ? '38' : '37']: its } : {};
};
