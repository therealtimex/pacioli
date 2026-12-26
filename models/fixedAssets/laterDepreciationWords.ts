/**
 * Task fa5 (#250): what drafting a month's depreciation says when an asset
 * has depreciation, or its disposal, dated outside the month. The agent's
 * words (en, vi); the figures are depreciationDue's (fixedAssets.ts).
 *
 * Task al1 (#251): the two sentences on later entries also serve prepaid and
 * deferred schedules (allocationDue): the same rule, in the same words.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { MonthRoom, ScheduleEntry } from 'models/schedules/monthRoom';
import { Words, amountIn, dayIn } from './reconciliation';

type Language = 'en' | 'vi';
const LISTED = 10;

type Later = Pick<MonthRoom, 'due' | 'missing'> & { later: ScheduleEntry[] };
/** What the schedule spreads: an asset's depreciation, or an allocation. */
export type Spreads = 'depreciation' | 'allocation';
const NOUN: Record<Spreads, Words> = {
  depreciation: { en: 'depreciation', vi: 'khấu hao' },
  allocation: { en: 'allocation', vi: 'phân bổ' },
};

const both = (f: (l: Language) => string): Words => ({
  en: f('en'),
  vi: f('vi'),
});

/** 2026-03 (en, pl) / 03/2026 (vi). */
export const monthIn = (month: string, l: Language | 'pl') =>
  l === 'vi' ? `${month.slice(5, 7)}/${month.slice(0, 4)}` : month;

/** At most ten, then how many more. */
function listed<T>(all: T[], one: (x: T) => string, l: Language): string {
  const shown = all.slice(0, LISTED).map(one).join('; ');
  const more = all.length - LISTED;
  if (more <= 0) return shown;
  return l === 'vi'
    ? `${shown}; và ${more} mục khác`
    : `${shown}; and ${more} more`;
}

/** Each later entry: its date, amount, and whether it is a draft or a match. */
function laterList(fyo: Fyo, later: ScheduleEntry[], l: Language): string {
  return listed(
    later,
    (e) => {
      const state = e.match
        ? l === 'vi'
          ? ', đã đối chiếu'
          : ', matched to it'
        : e.submitted
        ? ''
        : l === 'vi'
        ? ', bản nháp'
        : ', a draft';
      return `${e.entry} (${dayIn(e.date, l)}, ${amountIn(
        fyo,
        e.amount,
        l
      )}${state})`;
    },
    l
  );
}

/** Part of what is due is drafted; entries dated later hold the rest. */
export function partlyLaterWords(
  fyo: Fyo,
  code: string,
  date: string,
  d: Later,
  spreads: Spreads = 'depreciation'
): Words {
  return both((l) => {
    const noun = NOUN[spreads][l];
    const a = (m: Money) => amountIn(fyo, m, l);
    const list = laterList(fyo, d.later, l);
    const held = a(d.due.sub(d.missing));
    return l === 'vi'
      ? `${code}: lập ${a(d.missing)} trong ${a(
          d.due
        )} còn phải ${noun} đến ngày ${dayIn(
          date,
          l
        )}. ${held} còn lại đã nằm trong các bút toán ghi ngày sau: ${list}. Nếu có bút toán ghi thừa thì cho sửa, rồi lập lại ${noun} tháng này.`
      : `${code}: ${a(d.missing)} of the ${a(d.due)} due to ${dayIn(
          date,
          l
        )} is drafted. Entries dated later already hold the other ${held}: ${list}. If one of them books too much, have it corrected, then draft the month again.`;
  });
}

/**
 * Nothing is drafted for it: entries dated later hold what is due,
 * or more than its schedule allows (core-dev: then never "include").
 */
export function coveredLaterWords(
  fyo: Fyo,
  code: string,
  month: string,
  d: Later,
  spreads: Spreads = 'depreciation'
): Words {
  return both((l) => {
    const noun = NOUN[spreads][l];
    const m = monthIn(month, l);
    const list = laterList(fyo, d.later, l);
    if (d.missing.isNegative()) {
      const over = amountIn(fyo, d.missing.neg(), l);
      return l === 'vi'
        ? `Không lập ${noun} tháng ${m} cho ${code}: với các bút toán ghi ngày sau, số đã ghi vượt lịch ${noun} ${over}: ${list}. Hãy kiểm tra các bút toán đó.`
        : `Nothing is drafted for ${code} for ${m}: with the entries dated later, its ${noun} is ${over} above its schedule: ${list}. Check those entries.`;
    }
    return l === 'vi'
      ? `Không lập ${noun} tháng ${m} cho ${code}: các bút toán ghi ngày sau đã gồm ${noun} tháng này: ${list}.`
      : `Nothing is drafted for ${code} for ${m}: the entries dated later already include it: ${list}.`;
  });
}

/** The asset's disposal is drafted, dated in the month or before. */
export function disposalDraftedWords(
  asset: string,
  month: string,
  disposal: { entry: string; date: string }
): Words {
  return both((l) => {
    const m = monthIn(month, l);
    const on = dayIn(disposal.date, l);
    return l === 'vi'
      ? `Không lập khấu hao tháng ${m} cho ${asset}: bản nháp ghi giảm ${disposal.entry} ngày ${on} đã ghi khấu hao của tài sản đến ngày đó. Nếu không ghi giảm nữa, hãy hủy bản nháp đó rồi lập lại khấu hao tháng ${m}.`
      : `Nothing is drafted for ${asset} for ${m}: its disposal draft ${disposal.entry}, dated ${on}, books its depreciation to that date. If the disposal isn't going ahead, discard that draft and draft ${m} again.`;
  });
}

/** Refused: assets still missing depreciation before a posted disposal. */
export function disposedLaterWords(
  fyo: Fyo,
  month: string,
  assets: {
    asset: string;
    missing: Money;
    disposal: { entry: string; date: string };
  }[]
): Words {
  return both((l) => {
    const m = monthIn(month, l);
    const list = listed(
      assets,
      ({ asset, missing, disposal }) => {
        const a = amountIn(fyo, missing, l);
        const on = dayIn(disposal.date, l);
        return l === 'vi'
          ? `${asset} (còn thiếu ${a}, đã ghi giảm ngày ${on} bởi ${disposal.entry})`
          : `${asset} (${a} missing, disposed of on ${on} by ${disposal.entry})`;
      },
      l
    );
    return l === 'vi'
      ? `Chưa lập khấu hao tháng ${m} cho tài sản nào. Có tài sản còn thiếu khấu hao tháng này nhưng đã được ghi giảm sau đó: ${list}. Ghi thêm khấu hao lúc này sẽ làm sai lãi hoặc lỗ của lần ghi giảm. Hãy nhờ kế toán hủy bút toán ghi giảm; rồi lập khấu hao tháng ${m}, cho duyệt và ghi sổ, rồi lập lại bút toán ghi giảm.`
      : `Depreciation for ${m} was not drafted for any asset. Depreciation is missing for an asset that was disposed of later: ${list}. Adding it now would make that disposal's gain or loss wrong. Have an accountant cancel the disposal; then draft ${m}, have it approved and posted, and draft the disposal again.`;
  });
}
