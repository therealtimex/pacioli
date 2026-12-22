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
      return {
        en: `${s} has ${en(x.booked)} booked, ${en(above)} more than the ${en(
          x.left
        )} left after ${list}, so nothing is drafted for it. If a journal entry has already put this right, leave it. If not, ${
          x.left.isZero()
            ? 'cancel all its allocations, then draft those months again so that the other schedules get theirs'
            : `cancel its latest allocations until no more than ${en(
                x.left
              )} is booked, then draft those months again`
        }. If those months are closed, leave them and ask your accountant to take ${en(
          above
        )} back in an open month.`,
        vi: `${s} đã ghi sổ ${vi(x.booked)}, nhiều hơn ${vi(
          above
        )} so với số ${vi(
          x.left
        )} còn lại sau ${list}, nên không lập thêm phân bổ. Nếu đã có bút toán điều chỉnh việc này, hãy để nguyên. Nếu chưa, hãy hủy ${
          x.left.isZero()
            ? 'tất cả các bút toán phân bổ của lịch này, rồi lập lại phân bổ các tháng đó cho những lịch còn lại'
            : `các bút toán phân bổ gần nhất cho đến khi số đã ghi không quá ${vi(
                x.left
              )}, rồi lập lại phân bổ các tháng đó`
        }. Nếu các tháng đó đã khóa sổ, hãy để nguyên và nhờ kế toán ghi giảm ${vi(
          above
        )} trong một tháng còn mở.`,
        pl: `Dla harmonogramu ${s} zaksięgowano ${pl(x.booked)}, o ${pl(
          above
        )} więcej niż ${pl(
          x.left
        )}, które zostaje po uwzględnieniu ${zwrotu} ${list}, więc nic nie jest dla niego przygotowywane. Jeśli skorygowano to już osobnym zapisem, nic nie zmieniaj. Jeśli nie, anuluj ${
          x.left.isZero()
            ? 'wszystkie jego rozliczenia, a potem przygotuj szkice za te miesiące ponownie, aby objęły pozostałe harmonogramy'
            : `jego najnowsze rozliczenia, aż zaksięgowane będzie nie więcej niż ${pl(
                x.left
              )}, a potem przygotuj szkice za te miesiące ponownie`
        }. Jeśli te miesiące są zamknięte, zostaw je i poproś księgowego o wycofanie ${pl(
          above
        )} w otwartym miesiącu.`,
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
  return {
    en: body.en + drafts.en,
    vi: body.vi + drafts.vi,
    pl: body.pl + drafts.pl,
  };
}
