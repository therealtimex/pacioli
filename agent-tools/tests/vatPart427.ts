/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 427: a company whose filed returns have a part of the VAT on accounts
 * below 33311, for the specs. In thousands; the owner answers as on the page.
 */
import { handleApprovalsRequest } from '../approverHttp';
import { vatFiledPage } from '../vat/setVatFiled';
import { company } from './below33311Company427';
import { Any, TOKEN } from './vatCompany287';
import { save } from './vatFiled403';
import { at, belowAt, unpaidAt } from './vatReturnMoment';

const BEFORE = '2026-11-25T03:00:00.000Z';
const UPDATE = '2026-11-26T03:00:00.000Z';
const AFTER = '2026-12-28T05:00:00.000Z';
const thousand = (x: unknown) => Math.round(Number(x ?? 0)) / 1000;

export type Month = [bills: number, main: number, below: number[]];
export type Filed = [v40: number, v43: number, v37?: number];
/** Recorded by the older version, or after the update. */
export type Kind = 'old' | 'new';
export const C = (...below: number[]): Month => [130, 410, below];
export const A = (...below: number[]): Month => [730, 410, below];
export const B = (...below: number[]): Month => [460, 410, below];
export const H = (...below: number[]): Month => [100, 200, below];

export async function begin(
  kind: Kind,
  months: Record<string, Month>,
  filing?: Any
) {
  const c = (await company(filing)) as Any;
  const { fyo } = c;
  const sales: Record<string, Any[]> = {};
  await at(BEFORE, async () => {
    for (const [m, [bills, main, below]] of Object.entries(months)) {
      await c.bill(`${m}-05`, bills / 100);
      await c.sale(`${m}-06`, main / 100, 'Chính');
      sales[m] = [];
      for (const vat of below)
        sales[m].push(await c.sale(`${m}-07`, vat / 100, 'Dưới'));
    }
    await c.bill('2026-11-05', 5.05);
    await c.sale('2026-11-06', 1.2, 'Chính');
  });
  let updated = false;
  const update = async () => {
    if (updated) return;
    updated = true;
    await c.update();
    await belowAt(fyo, UPDATE);
    await unpaidAt(fyo, '2026-08-01T03:00:00.000Z');
  };
  if (kind === 'new') await update();
  const now = <T>(act: () => Promise<T>) => at(updated ? AFTER : BEFORE, act);
  /** As the page does; [22] of a return after an old one is given. */
  const record = (
    period: string,
    [v40, v43, v37 = 0]: Filed,
    { in22 = 0, ...more }: Any = {}
  ) =>
    now(async () => {
      const page = (await vatFiledPage(fyo, period)) as Any;
      const given = page.now.asks22 ? in22 : 0;
      // A typing mistake is corrected beside the figures of then.
      const beside = more.kind === 'corrected' ? page.then : page.now;
      const net = Number(beside.net) + (v37 - given) * 1000;
      const dong = (x: number) => String(Math.round(Math.max(x, 0)));
      const out = await save(c, {
        ...(page.record
          ? { period, record: page.record.record, filedOn: page.today }
          : { period, kind: 'first', filedOn: page.dueOn }),
        figures: {
          ...{ '40': dong(v40 * 1000), '43': dong(v43 * 1000) },
          ...{ '37': dong(v37 * 1000), '38': '0' },
        },
        shown: { '40': dong(net), '43': dong(-net) },
        ...(page.now.asks22 ? { carriedForwardIn: dong(given * 1000) } : {}),
        ...more,
      });
      if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    });
  const listed = (period = '2026-10') =>
    now(async (): Promise<Any[]> => {
      const page = (await vatFiledPage(fyo, period)) as Any;
      return page.now.canBe.filter((x: Any) => x.beside) as Any[];
    });
  /** What the page shows for a further return, below zero a credit. */
  const net = (period: string) =>
    now(async () => {
      const page = (await vatFiledPage(fyo, period)) as Any;
      return thousand(page.now.net);
    });
  const answer = async (vatAnswered: Any) => {
    const out = await now<Any>(() =>
      handleApprovalsRequest(
        {
          ...{ method: 'POST', action: 'settings', query: {} },
          body: {
            vatAnswered,
            ...{ approverId: 'Chủ', approverKind: 'human', reason: 'test' },
          },
          headers: { authorization: `Bearer ${TOKEN}` },
        } as Any,
        { getFyo: () => fyo } as Any
      )
    );
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  /** Its [37] was for something that isn't in Pacioli. */
  const answer37 = async (period: string, vat: number) => {
    const page = (await now(() => vatFiledPage(fyo, period))) as Any;
    const part = { of: 'else', period: '', way: 'against' };
    await answer({
      ...{ period, record: page.record.record },
      answers: { '37': [{ ...part, vat: String(vat * 1000) }] },
    });
  };
  /** Takes the period's last record back. */
  const undo = (period: string) =>
    now(async () => {
      const page = (await vatFiledPage(fyo, period)) as Any;
      const { record } = page.record;
      const out = await save(c, { period, kind: 'undone', record });
      if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    });
  /** Which [22] the filed return had: that [43], or the one shown then. */
  const say22 = async (period: string, had: 'filed' | 'shown') => {
    const x = (await listed(period)).find((d) => d.in22);
    if (!x) throw new Error(`no [22] asked: ${period}`);
    const { of, way } = x;
    const at = had === 'filed' ? 'own' : 'none';
    await answer({ period, places: [{ of, period, way, at }] });
  };
  /** What a return, or the calendar, names without an amount to pay. */
  const unclear = async (by = '2026-11') => {
    const { issues } = await now<Any>(() =>
      by === 'calendar'
        ? c.read('get_tax_calendar', { asOf: '2026-12-28', horizon: '13weeks' })
        : c.read('get_vat_return', { period: by })
    );
    const of = (code: string): Any[] =>
      issues.find((i: Any) => i.code === code)?.periods ?? [];
    return [
      ...of('SALES_VAT_MAYBE_NOT_FILED').map(
        (x) =>
          `${String(x.period).slice(5)} ${
            x.vat === undefined
              ? `papers ${String((x.documents ?? []).length)}`
              : thousand(x.vat)
          } ${String(x.why)}`
      ),
      ...of('FILED_22_NOT_CARRIED').map(
        (x) =>
          `${String(x.period).slice(5)} [22] ${thousand(x.shown)}/${thousand(
            x.filed
          )}${x.wrong ? ' wrong' : ''}`
      ),
    ].join(', ');
  };
  const in22 = async (by: string) => {
    const r = await now<Any>(() => c.read('get_vat_return', { period: by }));
    const value = r.indicators.find((x: Any) => x.id === '22')?.value;
    return value === null || value === undefined ? null : thousand(value);
  };
  /** By the order of the sales: which return has each. */
  const say = async (
    places: (string | null)[],
    of = '2026-10',
    page = '2026-10'
  ) => {
    const all = await listed(page);
    const its = places.flatMap((place, i) => {
      const x = all.find(
        (d) => d.of === `SalesInvoice/${String(sales[of][i].name)}`
      );
      if (!place) return [];
      if (!x) throw new Error(`not listed: ${of} ${i}`);
      const [where, by] = place.split(' ');
      const { period, way } = x;
      return [{ of: x.of, period, way, at: where, ...(by ? { in: by } : {}) }];
    });
    await answer({ period: page, places: its });
  };
  /** What a return names of a month. */
  const named = async (of = '2026-10', by = '2026-11') => {
    const r = await now<Any>(() => c.read('get_vat_return', { period: by }));
    const x = r.issues
      .find((i: Any) => i.code === 'FILED_LATER')
      ?.periods.find((p: Any) => p.period === of);
    if (!x) return null;
    const { asks33311: asks, below33311: its } = x;
    if (asks)
      return {
        asks: [asks.vat, asks.without, asks.with].map(thousand),
        open: asks.open,
      };
    return its
      ? [its.toPay, its.in37, its.lessToPay, its.in38].map(thousand)
      : { favour: thousand(x.favour), against: thousand(x.against) };
  };
  /** All that is named of a month: more to pay, or below zero less. */
  const all = async (of: string, by = '2026-11') => {
    const r = await now<Any>(() => c.read('get_vat_return', { period: by }));
    const x = r.issues
      .find((i: Any) => i.code === 'FILED_LATER')
      ?.periods.find((p: Any) => p.period === of);
    return thousand(x?.against) - thousand(x?.favour);
  };
  /** What is named of October by November: less to pay, and more. */
  const sums = async () => {
    const r = await now<Any>(() =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    const x = r.issues
      .find((i: Any) => i.code === 'FILED_LATER')
      ?.periods.find((p: Any) => p.period === '2026-10');
    return [thousand(x?.favour), thousand(x?.against)];
  };
  const line = async (of = '2026-10') => {
    const asOf = '2026-12-28';
    const { obligations, unknown } = await now<Any>(() =>
      c.read('get_tax_calendar', { asOf, horizon: '13weeks' })
    );
    const x = [...obligations, ...(unknown ?? [])].find(
      (o: Any) => o.id === `vn-vat-${of}-supplementary`
    );
    return x ? (x.amount === null ? 'asks' : thousand(x.amount)) : null;
  };
  const differs = async () => {
    const r = await now<Any>(() =>
      c.read('get_vat_return', { period: '2026-10' })
    );
    return String(
      r.issues.find((i: Any) => i.code === 'FILED_DIFFERS')?.message ?? ''
    ).replace(/000\.00/g, '');
  };
  /** What a return says, by its code. */
  /** One notice of the page, or without a code all of them. */
  const words = async (by: string, code: string) => {
    const r = await now<Any>(() => c.read('get_vat_return', { period: by }));
    return String(
      r.issues
        .filter((i: Any) => !code || i.code === code)
        .map((i: Any) => i.message)
        .join(' ')
    ).replace(/000\.00/g, '');
  };
  const cancel = (of: string, i: number) => now(() => sales[of][i].cancel());
  const late = (day: string, vat: number, tax = 'Dưới') =>
    now<Any>(() => c.sale(day, vat / 100, tax));
  /** Which old month November's [22] asks for. */
  const asked = async () => {
    const r = await now<Any>(() =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    return r.notFilled.find((n: Any) => n.below33311)?.period ?? null;
  };
  return {
    ...{
      ...c,
      update,
      record,
      listed,
      say,
      named,
      line,
      differs,
      cancel,
      sales,
    },
    ...{
      late,
      all,
      net,
      sums,
      answer37,
      asked,
      words,
      undo,
      say22,
      unclear,
      in22,
      answer,
    },
  };
}

export const asks = (vat: number, without: number, open: number) => ({
  asks: [vat, without, Math.round((vat - without) * 1000) / 1000],
  open,
});
export type Named = ReturnType<typeof asks> | number[] | null;
