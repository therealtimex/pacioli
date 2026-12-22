/**
 * Task al1 (#283): what is said of a schedule whose source was returned in
 * all or part (en, vi: finance-architect's words, 2026-12-22).
 */
import type { Fyo } from 'fyo';
import { monthIn } from 'models/fixedAssets/laterDepreciationWords';
import { Words, amountIn } from 'models/fixedAssets/reconciliation';
import type { Money } from 'pesa';

export type ReturnedState =
  /** Taken off: it spreads what is left. */
  | 'reduced'
  /** Everything is returned, and no more is booked than that leaves. */
  | 'nothing-left'
  /** It can't be told how much is its own: the owner decides. */
  | 'stopped'
  /** More is booked than is left. */
  | 'too-much-booked';

export function returnedWords(
  fyo: Fyo,
  x: {
    schedule: string;
    source: string;
    returns: string[];
    amount: Money;
    state: ReturnedState;
    left: Money;
    booked: Money;
    monthly: Money;
    /** The month `monthly` starts; null when no month is left. */
    from: string | null;
    /** Schedules made on the source since it stopped. */
    newer: string[];
    /** What of the source is in no schedule; null when it can't be told. */
    rest: Money | null;
    /** Brought in with an opening. */
    opening: boolean;
    account: string;
    target: string;
    /** The account less what its schedules expect, over all dates. */
    differs: Money;
    /** It differs by exactly what is booked too much: nothing taken back. */
    untouched: boolean;
    /** The most it was ahead of its months at a month's end since then. */
    most: Money;
    /** How far it is ahead on the day asked. */
    ahead: Money;
    /** Drafts made before the return, for a month it changed. */
    drafts: string[];
  }
): Words {
  const { schedule: s, source, state, rest } = x;
  const newer = x.newer.join(', ');
  const many = x.newer.length > 1;
  const list = x.returns.join(', ');
  const say = (l: 'en' | 'vi') => (m: Money) => amountIn(fyo, m, l);
  const [en, vi] = [say('en'), say('vi')];
  const several = x.drafts.length > 1;
  const drafts = x.drafts.length
    ? {
        en: ` ${x.drafts.join(', ')} ${
          several ? 'were' : 'was'
        } drafted before the return: discard ${
          several ? 'them and draft those months' : 'it and draft that month'
        } again.`,
        vi: ` ${several ? 'Các bản nháp' : 'Bản nháp'} ${x.drafts.join(
          ', '
        )} được lập trước khi trả lại: hãy bỏ ${
          several
            ? 'các bản nháp này rồi lập lại phân bổ các tháng đó'
            : 'bản nháp này rồi lập lại phân bổ tháng đó'
        }.`,
      }
    : { en: '', vi: '' };
  /** The months were booked in full, and then taken back by hand. */
  const undo = {
    en: 'ask your accountant to cancel those entries and the allocations of the same months, then draft those months and every month after them again.',
    vi: 'hãy nhờ kế toán hủy các bút toán đó cùng các bút toán phân bổ của những tháng đó, rồi lập lại phân bổ các tháng đó và mọi tháng sau.',
  };
  const body = ((): Words => {
    if (state === 'stopped' && newer && rest === null)
      return {
        en: `${s} has stopped since ${list}. ${newer} ${
          many ? 'were' : 'was'
        } set up on ${source} after that. If ${s} still has something to spread, ask your agent to set up a new schedule for it. If not, there is nothing to do for ${s}.`,
        vi: `${s} đã dừng từ khi có ${list}. Sau đó ${newer} đã được lập cho ${source}. Nếu ${s} vẫn còn phần cần phân bổ, hãy nhờ trợ lý lập lịch phân bổ mới cho phần đó. Nếu không, ${s} không cần làm gì thêm.`,
      };
    if (state === 'stopped' && newer && rest?.isPositive())
      return {
        en: `${s} has stopped since ${list}. ${newer} ${
          many ? 'were' : 'was'
        } set up on ${source} after that, but ${en(
          rest
        )} of ${source} isn't in any schedule. If part of that is ${s}'s, ask your agent to set up a new schedule for it. If not, there is nothing to do for ${s}.`,
        vi: `${s} đã dừng từ khi có ${list}. Sau đó ${newer} đã được lập cho ${source}, nhưng còn ${vi(
          rest
        )} của ${source} chưa thuộc lịch phân bổ nào. Nếu một phần trong đó thuộc về ${s}, hãy nhờ trợ lý lập lịch phân bổ mới cho phần đó. Nếu không, ${s} không cần làm gì thêm.`,
      };
    if (state === 'stopped' && newer)
      return {
        en: `${s} has stopped: ${newer} ${
          many ? 'were' : 'was'
        } made on ${source} after ${list}, and ${
          many ? 'spread' : 'spreads'
        } what was left. What is already posted for ${s} stays.`,
        vi: `${s} đã dừng: ${newer} được lập cho ${source} sau ${list} và phân bổ phần còn lại. Các tháng đã ghi sổ của ${s} được giữ nguyên.`,
      };
    if (state === 'stopped')
      return {
        en: `${s} has stopped: ${list} gave back ${en(
          x.amount
        )} of ${source}, and Pacioli can't tell how much of that belongs to ${s}. What is already posted stays. Decide how much ${s} still has to spread, and over which months, then ask your agent to set up a new schedule for that amount.`,
        vi: `${s} đã dừng: ${list} đã trả lại ${vi(
          x.amount
        )} của ${source}, nhưng Pacioli không biết bao nhiêu trong đó thuộc về ${s}. Các tháng đã ghi sổ được giữ nguyên. Hãy xác định ${s} còn phải phân bổ bao nhiêu và trong những tháng nào, rồi nhờ trợ lý lập lịch phân bổ mới cho số đó.`,
      };
    if (state === 'too-much-booked') {
      const above = x.booked.sub(x.left);
      const said = {
        en: `${s} has ${en(x.booked)} booked, ${en(above)} more than the ${en(
          x.left
        )} left after ${list}, so nothing is drafted for it.`,
        vi: `${s} đã ghi sổ ${vi(x.booked)}, nhiều hơn ${vi(
          above
        )} so với số ${vi(
          x.left
        )} còn lại sau ${list}, nên không lập thêm phân bổ.`,
      };
      if (x.differs.isZero())
        return {
          en: `${said.en} ${x.account} already agrees with the schedules, so there is nothing to correct.`,
          vi: `${said.vi} ${x.account} đã khớp với các lịch phân bổ, nên không cần điều chỉnh gì.`,
        };
      // The way back when nothing was taken back by hand.
      const way = {
        en: `ancel its latest allocations until no more than ${en(
          x.left
        )} is booked, then draft those months again. If those months are closed, leave them and ask your accountant to take ${en(
          above
        )} back in an open month.`,
        vi: `ãy hủy các bút toán phân bổ gần nhất cho đến khi số đã ghi không quá ${vi(
          x.left
        )}, rồi lập lại phân bổ các tháng đó. Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán ghi giảm ${vi(
          above
        )} trong một tháng còn mở.`,
      };
      if (x.untouched)
        return {
          en: `${said.en} C${way.en}`,
          vi: `${said.vi} H${way.vi}`,
        };
      const by = x.differs.abs();
      if (x.differs.isNegative())
        return {
          en: `${said.en} ${x.account} is ${en(
            by
          )} below what the schedules expect. If journal entries have already taken part of it back, ask your accountant to take back only the ${en(
            by
          )} that is missing. If none have, c${way.en}`,
          vi: `${said.vi} ${x.account} đang thấp hơn ${vi(
            by
          )} so với số các lịch phân bổ còn lại. Nếu đã có bút toán ghi giảm lại một phần, hãy nhờ kế toán chỉ ghi giảm thêm ${vi(
            by
          )} còn thiếu. Nếu chưa có, h${way.vi}`,
        };
      return {
        en: `${said.en} ${x.account} is ${en(
          by
        )} above what the schedules expect. If journal entries have already taken back what was too much, ${
          undo.en
        } If those months are closed, leave them, and ask your accountant to move ${en(
          by
        )} from ${x.account} to ${
          x.target
        } over the months ${s} has left. If there are no such entries, c${
          way.en
        }`,
        vi: `${said.vi} ${x.account} đang cao hơn ${vi(
          by
        )} so với số các lịch phân bổ còn lại. Nếu đã có bút toán ghi giảm phần thừa, ${
          undo.vi
        } Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán chuyển ${vi(
          by
        )} từ ${x.account} sang ${
          x.target
        } trong các tháng còn lại của ${s}. Nếu không có bút toán nào như vậy, h${
          way.vi
        }`,
      };
    }
    if (state === 'nothing-left')
      return {
        en: `${list} gave back ${en(
          x.amount
        )} of ${source}, so nothing is left for ${s} to spread and nothing more is drafted for it.${
          x.opening
            ? ' If earlier months were booked by hand, ask your accountant to take them back.'
            : ''
        }`,
        vi: `${list} đã trả lại ${vi(
          x.amount
        )} của ${source}, nên ${s} không còn gì để phân bổ và không được lập thêm.${
          x.opening
            ? ' Nếu các tháng trước đã được ghi sổ bằng tay, hãy nhờ kế toán ghi giảm lại.'
            : ''
        }`,
      };
    return {
      en: `${list} gave back ${en(
        x.amount
      )} of ${source}, so ${s} now spreads ${en(x.left)} in all${
        x.from ? `: ${en(x.monthly)} a month from ${monthIn(x.from, 'en')}` : ''
      }. If the service has ended, don't approve these months: tell your accountant.`,
      vi: `${list} đã trả lại ${vi(
        x.amount
      )} của ${source}, nên ${s} nay phân bổ tổng cộng ${vi(x.left)}${
        x.from
          ? `: mỗi tháng ${vi(x.monthly)}, từ tháng ${monthIn(x.from, 'vi')}`
          : ''
      }. Nếu dịch vụ đã chấm dứt, đừng duyệt các tháng này mà hãy báo cho kế toán.`,
    };
  })();
  const twice = ((): Words => {
    if (state !== 'reduced') return { en: '', vi: '' };
    if (x.most.isPositive() && x.differs.isPositive()) {
      const n = x.most.gt(x.differs) ? x.differs : x.most;
      return {
        en: ` ${s} had ${en(
          x.most
        )} more posted than its months came to, so Pacioli drafts less until that is made up. ${
          x.account
        } is ${en(
          n
        )} above what the schedules expect. If journal entries have already taken back what was too much, it is being corrected twice: ${
          undo.en
        } If those months are closed, leave them, and ask your accountant to move ${en(
          n
        )} from ${x.account} to ${
          x.target
        } in the months when less is drafted. If there are no such entries, there is nothing to correct for ${s}.`,
        vi: ` ${s} từng ghi sổ nhiều hơn ${vi(
          x.most
        )} so với số phải phân bổ, nên Pacioli lập ít hơn cho đến khi bù đủ. ${
          x.account
        } đang cao hơn ${vi(
          n
        )} so với số các lịch phân bổ còn lại. Nếu đã có bút toán ghi giảm phần thừa, khoản này đang bị điều chỉnh hai lần: ${
          undo.vi
        } Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán chuyển ${vi(
          n
        )} từ ${x.account} sang ${
          x.target
        } trong những tháng được lập ít hơn. Nếu không có bút toán nào như vậy, ${s} không cần điều chỉnh gì.`,
      };
    }
    if (x.ahead.isPositive() && x.differs.isZero())
      return {
        en: ` ${s} has ${en(
          x.ahead
        )} more posted than its months come to, so Pacioli drafts less until that is made up. Don't take it back with a journal entry: it would be corrected twice.`,
        vi: ` ${s} đã ghi sổ nhiều hơn ${vi(
          x.ahead
        )} so với số phải phân bổ đến nay, nên Pacioli lập ít hơn cho đến khi bù đủ. Đừng ghi giảm bằng bút toán khác, vì khoản này sẽ bị điều chỉnh hai lần.`,
      };
    return { en: '', vi: '' };
  })();
  return {
    en: body.en + twice.en + drafts.en,
    vi: body.vi + twice.vi + drafts.vi,
  };
}

/**
 * #282: what is still posted for a schedule whose source is cancelled, by
 * how the account stands: `posted` in all, `differs` from the others.
 */
export function stillPostedWords(
  fyo: Fyo,
  account: string,
  entries: string,
  posted: Money,
  differs: Money
): Words {
  if (differs.isZero())
    return {
      en: ` Its allocations ${entries} stay posted. ${account} already agrees with the other schedules, so there is nothing to correct.`,
      vi: ` Các bút toán phân bổ ${entries} được giữ nguyên trên sổ. ${account} đã khớp với các lịch còn lại, nên không cần điều chỉnh gì.`,
    };
  const en = amountIn(fyo, differs.abs(), 'en');
  const vi = amountIn(fyo, differs.abs(), 'vi');
  if (differs.eq(posted.neg()))
    return {
      en: ` Its allocations ${entries} are still posted: ask your accountant to cancel them, then draft those months again so that the other schedules get theirs.`,
      vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ: hãy nhờ kế toán hủy, rồi lập lại phân bổ các tháng đó cho những lịch còn lại.`,
    };
  if (differs.isNegative())
    return {
      en: ` Its allocations ${entries} are still posted, and ${account} is ${en} below what the other schedules still have to spread. If journal entries have already taken part of them back, ask your accountant to take back only the ${en} that is missing. If none have, ask your accountant to cancel these allocations, then draft those months again so that the other schedules get theirs.`,
      vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ, và ${account} đang thấp hơn ${vi} so với số các lịch còn lại phải phân bổ. Nếu đã có bút toán ghi giảm lại một phần, hãy nhờ kế toán chỉ ghi giảm thêm ${vi} còn thiếu. Nếu chưa có, hãy nhờ kế toán hủy các bút toán phân bổ này, rồi lập lại phân bổ các tháng đó cho những lịch còn lại.`,
    };
  return {
    en: ` Its allocations ${entries} are still posted. If journal entries have already taken them back, leave them. If not, ask your accountant to cancel them, then draft those months again so that the other schedules get theirs. ${account} is ${en} above what the other schedules still have to spread: ask your accountant what that is.`,
    vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ. Nếu đã có bút toán ghi giảm lại các khoản này, hãy để nguyên. Nếu chưa, hãy nhờ kế toán hủy, rồi lập lại phân bổ các tháng đó cho những lịch còn lại. ${account} đang cao hơn ${vi} so với số các lịch còn lại phải phân bổ: hãy hỏi kế toán đó là khoản gì.`,
  };
}
