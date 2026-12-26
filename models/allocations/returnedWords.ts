/**
 * Task al1 (#283): what is said of a schedule whose source was returned in
 * all or part (en, vi: finance-architect's words, 2026-12-22; pl from them,
 * for the schedules page).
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

/** The words the schedules page shows, in each of its languages. */
export type PageWords = Words & { pl: string };

/** How the months booked past `left` are taken back, less its first letter. */
function wayBack(fyo: Fyo, left: Money, above: Money): PageWords {
  const say = (l: 'en' | 'vi' | 'pl') => (m: Money) => amountIn(fyo, m, l);
  const [en, vi, pl] = [say('en'), say('vi'), say('pl')];
  return {
    en: `ancel ${
      left.isZero()
        ? 'all its allocations, then draft those months again so that the other schedules get theirs'
        : `its latest allocations until no more than ${en(
            left
          )} is booked, then draft those months again`
    }. If those months are closed, leave them and ask your accountant to take ${en(
      above
    )} back in an open month.`,
    vi: `ãy hủy ${
      left.isZero()
        ? 'tất cả các bút toán phân bổ của lịch này, rồi lập lại phân bổ các tháng đó cho những lịch còn lại'
        : `các bút toán phân bổ gần nhất cho đến khi số đã ghi không quá ${vi(
            left
          )}, rồi lập lại phân bổ các tháng đó`
    }. Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán ghi giảm ${vi(
      above
    )} trong một tháng còn mở.`,
    pl: `nuluj ${
      left.isZero()
        ? 'wszystkie jego rozliczenia, a potem przygotuj szkice za te miesiące ponownie, aby objęły pozostałe harmonogramy'
        : `jego najnowsze rozliczenia, aż zaksięgowane będzie nie więcej niż ${pl(
            left
          )}, a potem przygotuj szkice za te miesiące ponownie`
    }. Jeśli te miesiące są zamknięte, zostaw je i poproś księgowego o wycofanie ${pl(
      above
    )} w otwartym miesiącu.`,
  };
}

/**
 * On a return's own approval (finding of 26 December 2026): what it leaves
 * booked too much, before it posts. `handled`: entries by hand had already
 * corrected some of the months, so what is left to do is only known after.
 */
export function returnToComeWords(
  fyo: Fyo,
  x: { schedule: string; booked: Money; left: Money; handled: boolean }
): PageWords {
  const above = x.booked.sub(x.left);
  const way = wayBack(fyo, x.left, above);
  const say = (l: 'en' | 'vi' | 'pl') => (m: Money) => amountIn(fyo, m, l);
  const [en, vi, pl] = [say('en'), say('vi'), say('pl')];
  const s = x.schedule;
  const none = x.left.isZero();
  const [bookedEn, bookedVi, bookedPl] = [
    none
      ? `nothing is left for ${s} to spread, but ${en(
          x.booked
        )} is already booked`
      : `${s} has ${en(x.booked)} booked, ${en(above)} more than the ${en(
          x.left
        )} left`,
    none
      ? `${s} không còn gì để phân bổ, nhưng đã ghi sổ ${vi(x.booked)}`
      : `${s} đã ghi sổ ${vi(x.booked)}, nhiều hơn ${vi(above)} so với số ${vi(
          x.left
        )} còn lại`,
    none
      ? `${s} nie będzie mieć już nic do rozliczenia, ale zaksięgowano już ${pl(
          x.booked
        )}`
      : `dla harmonogramu ${s} będzie zaksięgowane ${pl(x.booked)}, o ${pl(
          above
        )} więcej niż ${pl(x.left)}, które zostaje`,
  ];
  return {
    en: `Once this return posts, ${bookedEn}. ${
      x.handled
        ? 'Part of this was already corrected by hand: “Prepaid and deferred” then says what is still to correct.'
        : `After that, c${way.en}`
    }`,
    vi: `Khi chứng từ trả lại này được ghi sổ, ${bookedVi}. ${
      x.handled
        ? 'Một phần số này đã được điều chỉnh bằng bút toán riêng: sau đó trang “Chi phí trả trước và doanh thu chưa thực hiện” sẽ cho biết còn phải điều chỉnh gì.'
        : `Sau đó, h${way.vi}`
    }`,
    pl: `Gdy ten zwrot zostanie zaksięgowany, ${bookedPl}. ${
      x.handled
        ? 'Część tego skorygowano już osobnym zapisem: strona „Rozliczenia międzyokresowe” pokaże wtedy, co jeszcze trzeba skorygować.'
        : `Potem a${way.pl}`
    }`,
  };
}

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
    /** Issue 320: what to do, when others on the account were touched too. */
    hand: PageWords | null;
    /** It differs by exactly what is booked too much: nothing taken back. */
    untouched: boolean;
    /** The most it was ahead of its months at a month's end since then. */
    most: Money;
    /** How far it is ahead on the day asked. */
    ahead: Money;
    /** Drafts made before the return, for a month it changed. */
    drafts: string[];
  }
): PageWords {
  const { schedule: s, source, state, rest } = x;
  const newer = x.newer.join(', ');
  const many = x.newer.length > 1;
  const list = x.returns.join(', ');
  const say = (l: 'en' | 'vi' | 'pl') => (m: Money) => amountIn(fyo, m, l);
  const [en, vi, pl] = [say('en'), say('vi'), say('pl')];
  const returns = x.returns.length > 1;
  const [zwrot, zwrotu] = returns ? ['Zwroty', 'zwrotów'] : ['Zwrot', 'zwrotu'];
  const gaveBack = `${zwrot} ${list} ${returns ? 'objęły' : 'objął'} ${pl(
    x.amount
  )} z dokumentu ${source}`;
  const made = `dla dokumentu ${source} utworzono ${
    many ? 'harmonogramy' : 'harmonogram'
  } ${newer}`;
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
        pl: ` ${several ? 'Szkice' : 'Szkic'} ${x.drafts.join(
          ', '
        )} przygotowano przed zwrotem: usuń ${
          several
            ? 'je i przygotuj szkice za te miesiące'
            : 'go i przygotuj szkic za ten miesiąc'
        } ponownie.`,
      }
    : { en: '', vi: '', pl: '' };
  /** The months were booked in full, and then taken back by hand. */
  const undo = {
    en: 'ask your accountant to cancel those entries and the allocations of the same months, then draft those months and every month after them again.',
    vi: 'hãy nhờ kế toán hủy các bút toán đó cùng các bút toán phân bổ của những tháng đó, rồi lập lại phân bổ các tháng đó và mọi tháng sau.',
    pl: 'poproś księgowego o anulowanie tych zapisów i rozliczeń za te same miesiące, a potem przygotuj ponownie szkice za te miesiące i za wszystkie późniejsze.',
  };
  const body = ((): PageWords => {
    if (state === 'stopped' && newer && rest === null)
      return {
        en: `${s} has stopped since ${list}. ${newer} ${
          many ? 'were' : 'was'
        } set up on ${source} after that. If ${s} still has something to spread, ask your agent to set up a new schedule for it. If not, there is nothing to do for ${s}.`,
        vi: `${s} đã dừng từ khi có ${list}. Sau đó ${newer} đã được lập cho ${source}. Nếu ${s} vẫn còn phần cần phân bổ, hãy nhờ trợ lý lập lịch phân bổ mới cho phần đó. Nếu không, ${s} không cần làm gì thêm.`,
        pl: `Harmonogram ${s} jest zatrzymany od ${zwrotu} ${list}. Potem ${made}. Jeśli ${s} ma jeszcze coś do rozliczenia, poproś agenta o nowy harmonogram dla tej części. Jeśli nie, dla ${s} nie trzeba nic robić.`,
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
        pl: `Harmonogram ${s} jest zatrzymany od ${zwrotu} ${list}. Potem ${made}, ale ${pl(
          rest
        )} z dokumentu ${source} nie należy do żadnego harmonogramu. Jeśli część tej kwoty dotyczy ${s}, poproś agenta o nowy harmonogram dla tej części. Jeśli nie, dla ${s} nie trzeba nic robić.`,
      };
    if (state === 'stopped' && newer)
      return {
        en: `${s} has stopped: ${newer} ${
          many ? 'were' : 'was'
        } made on ${source} after ${list}, and ${
          many ? 'spread' : 'spreads'
        } what was left. What is already posted for ${s} stays.`,
        vi: `${s} đã dừng: ${newer} được lập cho ${source} sau ${list} và phân bổ phần còn lại. Các tháng đã ghi sổ của ${s} được giữ nguyên.`,
        pl: `Harmonogram ${s} jest zatrzymany: po dacie ${zwrotu} ${list} ${made}, ${
          many ? 'które rozliczają' : 'który rozlicza'
        } to, co zostało. To, co już zaksięgowano dla ${s}, pozostaje.`,
      };
    if (state === 'stopped')
      return {
        en: `${s} has stopped: ${list} gave back ${en(
          x.amount
        )} of ${source}, and Pacioli can't tell how much of that belongs to ${s}. What is already posted stays. Decide how much ${s} still has to spread, and over which months, then ask your agent to set up a new schedule for that amount.`,
        vi: `${s} đã dừng: ${list} đã trả lại ${vi(
          x.amount
        )} của ${source}, nhưng Pacioli không biết bao nhiêu trong đó thuộc về ${s}. Các tháng đã ghi sổ được giữ nguyên. Hãy xác định ${s} còn phải phân bổ bao nhiêu và trong những tháng nào, rồi nhờ trợ lý lập lịch phân bổ mới cho số đó.`,
        pl: `Harmonogram ${s} jest zatrzymany: ${gaveBack}, a Pacioli nie wie, jaka część tej kwoty dotyczy ${s}. To, co już zaksięgowano, pozostaje. Ustal, ile ${s} ma jeszcze do rozliczenia i w których miesiącach, a potem poproś agenta o nowy harmonogram na tę kwotę.`,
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
        pl: `Dla harmonogramu ${s} zaksięgowano ${pl(x.booked)}, o ${pl(
          above
        )} więcej niż ${pl(
          x.left
        )}, które zostaje po uwzględnieniu ${zwrotu} ${list}, więc nic nie jest dla niego przygotowywane.`,
      };
      if (x.hand)
        return {
          en: said.en + x.hand.en,
          vi: said.vi + x.hand.vi,
          pl: said.pl + x.hand.pl,
        };
      if (x.differs.isZero())
        return {
          en: `${said.en} ${x.account} already agrees with the schedules, so there is nothing to correct.`,
          vi: `${said.vi} ${x.account} đã khớp với các lịch phân bổ, nên không cần điều chỉnh gì.`,
          pl: `${said.pl} Saldo konta ${x.account} zgadza się już z harmonogramami, więc nie trzeba nic korygować.`,
        };
      // The way back when nothing was taken back by hand.
      const way = wayBack(fyo, x.left, above);
      if (x.untouched)
        return {
          en: `${said.en} C${way.en}`,
          vi: `${said.vi} H${way.vi}`,
          pl: `${said.pl} A${way.pl}`,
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
          pl: `${said.pl} Saldo konta ${x.account} jest o ${pl(
            by
          )} niższe, niż wynika z harmonogramów. Jeśli część wycofano już osobnymi zapisami, poproś księgowego o wycofanie tylko brakujących ${pl(
            by
          )}. Jeśli nie, a${way.pl}`,
        };
      return {
        en: `${said.en} ${x.account} is ${en(
          by
        )} above what the schedules expect. If journal entries have already taken back what ${s} booked too much, ${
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
        )} so với số các lịch phân bổ còn lại. Nếu đã có bút toán ghi giảm phần ${s} ghi thừa, ${
          undo.vi
        } Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán chuyển ${vi(
          by
        )} từ ${x.account} sang ${
          x.target
        } trong các tháng còn lại của ${s}. Nếu không có bút toán nào như vậy, h${
          way.vi
        }`,
        pl: `${said.pl} Saldo konta ${x.account} jest o ${pl(
          by
        )} wyższe, niż wynika z harmonogramów. Jeśli nadwyżkę z ${s} wycofano już osobnymi zapisami, ${
          undo.pl
        } Jeśli te miesiące są zamknięte, zostaw je i poproś księgowego o przeniesienie ${pl(
          by
        )} z konta ${x.account} na konto ${
          x.target
        } w miesiącach, które pozostały harmonogramowi ${s}. Jeśli takich zapisów nie ma, a${
          way.pl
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
        pl: `${gaveBack}, więc ${s} nie ma już nic do rozliczenia i nic więcej nie jest dla niego przygotowywane.${
          x.opening
            ? ' Jeśli wcześniejsze miesiące zaksięgowano ręcznie, poproś księgowego o ich wycofanie.'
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
      pl: `${gaveBack}, więc harmonogram ${s} rozlicza teraz łącznie ${pl(
        x.left
      )}${
        x.from
          ? `: ${pl(x.monthly)} miesięcznie od ${monthIn(x.from, 'en')}`
          : ''
      }. Jeśli usługa się zakończyła, nie zatwierdzaj tych miesięcy i powiadom księgowego.`,
    };
  })();
  const twice = ((): PageWords => {
    if (state !== 'reduced') return { en: '', vi: '', pl: '' };
    if (x.most.isPositive() && x.differs.isPositive()) {
      const n = x.most.gt(x.differs) ? x.differs : x.most;
      return {
        en: ` ${s} had ${en(
          x.most
        )} more posted than its months came to, so Pacioli drafts less until that is made up. ${
          x.account
        } is ${en(
          n
        )} above what the schedules expect. If journal entries have already taken back what ${s} booked too much, it is being corrected twice: ${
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
        )} so với số các lịch phân bổ còn lại. Nếu đã có bút toán ghi giảm phần ${s} ghi thừa, khoản này đang bị điều chỉnh hai lần: ${
          undo.vi
        } Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán chuyển ${vi(
          n
        )} từ ${x.account} sang ${
          x.target
        } trong những tháng được lập ít hơn. Nếu không có bút toán nào như vậy, ${s} không cần điều chỉnh gì.`,
        pl: ` Dla harmonogramu ${s} zaksięgowano wcześniej o ${pl(
          x.most
        )} więcej, niż przypadało na jego miesiące, więc Pacioli przygotowuje mniej, aż to się wyrówna. Saldo konta ${
          x.account
        } jest o ${pl(
          n
        )} wyższe, niż wynika z harmonogramów. Jeśli nadwyżkę z ${s} wycofano już osobnymi zapisami, jest ona korygowana dwa razy: ${
          undo.pl
        } Jeśli te miesiące są zamknięte, zostaw je i poproś księgowego o przeniesienie ${pl(
          n
        )} z konta ${x.account} na konto ${
          x.target
        } w miesiącach, w których przygotowywane jest mniej. Jeśli takich zapisów nie ma, dla ${s} nie trzeba nic korygować.`,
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
        pl: ` Dla harmonogramu ${s} zaksięgowano o ${pl(
          x.ahead
        )} więcej, niż przypada dotąd na jego miesiące, więc Pacioli przygotowuje mniej, aż to się wyrówna. Nie wycofuj tego osobnym zapisem, bo zostałoby to skorygowane dwa razy.`,
      };
    return { en: '', vi: '', pl: '' };
  })();
  return {
    en: body.en + twice.en + drafts.en,
    vi: body.vi + twice.vi + drafts.vi,
    pl: body.pl + twice.pl + drafts.pl,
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
  differs: Money,
  /** Issue 320: what to do, when others on the account were touched too. */
  hand: PageWords | null = null
): PageWords {
  if (hand)
    return {
      en: ` Its allocations ${entries} are still posted.${hand.en}`,
      vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ.${hand.vi}`,
      pl: ` Jego rozliczenia ${entries} są nadal zaksięgowane.${hand.pl}`,
    };
  if (differs.isZero())
    return {
      en: ` Its allocations ${entries} stay posted. ${account} already agrees with the other schedules, so there is nothing to correct.`,
      vi: ` Các bút toán phân bổ ${entries} được giữ nguyên trên sổ. ${account} đã khớp với các lịch còn lại, nên không cần điều chỉnh gì.`,
      pl: ` Jego rozliczenia ${entries} pozostają zaksięgowane. Saldo konta ${account} zgadza się już z pozostałymi harmonogramami, więc nie trzeba nic korygować.`,
    };
  const en = amountIn(fyo, differs.abs(), 'en');
  const vi = amountIn(fyo, differs.abs(), 'vi');
  const pl = amountIn(fyo, differs.abs(), 'pl');
  if (differs.eq(posted.neg()))
    return {
      en: ` Its allocations ${entries} are still posted: ask your accountant to cancel them, then draft those months again so that the other schedules get theirs.`,
      vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ: hãy nhờ kế toán hủy, rồi lập lại phân bổ các tháng đó cho những lịch còn lại.`,
      pl: ` Jego rozliczenia ${entries} są nadal zaksięgowane: poproś księgowego o ich anulowanie, a potem przygotuj szkice za te miesiące ponownie, aby objęły pozostałe harmonogramy.`,
    };
  if (differs.isNegative())
    return {
      en: ` Its allocations ${entries} are still posted, and ${account} is ${en} below what the other schedules still have to spread. If journal entries have already taken part of them back, ask your accountant to take back only the ${en} that is missing. If none have, ask your accountant to cancel these allocations, then draft those months again so that the other schedules get theirs.`,
      vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ, và ${account} đang thấp hơn ${vi} so với số các lịch còn lại phải phân bổ. Nếu đã có bút toán ghi giảm lại một phần, hãy nhờ kế toán chỉ ghi giảm thêm ${vi} còn thiếu. Nếu chưa có, hãy nhờ kế toán hủy các bút toán phân bổ này, rồi lập lại phân bổ các tháng đó cho những lịch còn lại.`,
      pl: ` Jego rozliczenia ${entries} są nadal zaksięgowane, a saldo konta ${account} jest o ${pl} niższe niż kwota, którą mają jeszcze rozliczyć pozostałe harmonogramy. Jeśli część wycofano już osobnymi zapisami, poproś księgowego o wycofanie tylko brakujących ${pl}. Jeśli nie, poproś księgowego o anulowanie tych rozliczeń, a potem przygotuj szkice za te miesiące ponownie, aby objęły pozostałe harmonogramy.`,
    };
  return {
    en: ` Its allocations ${entries} are still posted. If journal entries have already taken them back, leave them. If not, ask your accountant to cancel them, then draft those months again so that the other schedules get theirs. ${account} is ${en} above what the other schedules still have to spread: ask your accountant what that is.`,
    vi: ` Các bút toán phân bổ ${entries} vẫn còn trên sổ. Nếu đã có bút toán ghi giảm lại các khoản này, hãy để nguyên. Nếu chưa, hãy nhờ kế toán hủy, rồi lập lại phân bổ các tháng đó cho những lịch còn lại. ${account} đang cao hơn ${vi} so với số các lịch còn lại phải phân bổ: hãy hỏi kế toán đó là khoản gì.`,
    pl: ` Jego rozliczenia ${entries} są nadal zaksięgowane. Jeśli wycofano je już osobnymi zapisami, zostaw je. Jeśli nie, poproś księgowego o ich anulowanie, a potem przygotuj szkice za te miesiące ponownie, aby objęły pozostałe harmonogramy. Saldo konta ${account} jest o ${pl} wyższe niż kwota, którą mają jeszcze rozliczyć pozostałe harmonogramy: zapytaj księgowego, co to jest.`,
  };
}
