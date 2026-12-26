import { h } from 'vue';
import OldBooksSection from '../../src/components/OldBooksSection.vue';
import { as, SIGNED_IN, steps } from '../as';
import {
  OLD_BOOKS_DIFFERS,
  OLD_BOOKS_MATCHES,
  OLD_BOOKS_CAUSES,
  OLD_BOOKS_PERIOD,
  OLD_BOOKS_ROUNDED,
  oldBooksOf,
} from '../sample/oldBooks';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const section =
  (
    answer: Parameters<typeof views>[0][string],
    o: {
      act?: string[];
      lang?: 'vi' | 'pl';
      as?: 'owner' | 'viewer';
      again?: Answers['oldBooksAgain'];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.as ?? 'owner'], lang: o.lang }, () =>
      answered(
        {
          view: views({ 'old-books': answer }),
          ...(o.again ? { oldBooksAgain: o.again } : {}),
        },
        () => steps(o.act ?? [], () => h(OldBooksSection))
      )
    );

export default defineEntry({
  id: 'old-books-section',
  title: 'Trial balance: compare with old books',
  group: 'Statements',
  source: 'OldBooksSection.vue',
  about:
    'Under the trial balance (issue 309): the comparisons of the old software’s trial balance with the opening balances in Pacioli, or of a period with the same days there (opening, debit, credit and closing of each account). Each has its file, day and result, says when the books have changed since, and has its own Compare again. The newest is open, with the differences and, beside every result, what it doesn’t show. The agent gives the file; nothing here corrects anything. Here the read is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The accounts match',
      render: section({ oldBooks: oldBooksOf(OLD_BOOKS_MATCHES) }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Compare again',
      focus: '[data-test=old-books-again]',
      render: section({ oldBooks: oldBooksOf(OLD_BOOKS_MATCHES) }),
    },
    {
      id: 'rounded',
      kind: 'other',
      label: 'Apart from rounding; both sides on 131; dollars not compared',
      render: section({ oldBooks: oldBooksOf(OLD_BOOKS_ROUNDED) }),
    },
    {
      id: 'differs',
      kind: 'other',
      label: 'Doesn’t match, the file isn’t whole, and older than the books',
      render: section({
        oldBooks: oldBooksOf(OLD_BOOKS_DIFFERS, OLD_BOOKS_MATCHES),
      }),
    },
    {
      id: 'differs-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      alone: true,
      render: section(
        { oldBooks: oldBooksOf(OLD_BOOKS_DIFFERS, OLD_BOOKS_MATCHES) },
        { lang: 'vi' }
      ),
    },
    {
      id: 'differs-pl',
      kind: 'long',
      label: 'And in Polish, the longest words',
      alone: true,
      render: section(
        { oldBooks: oldBooksOf(OLD_BOOKS_DIFFERS, OLD_BOOKS_MATCHES) },
        { lang: 'pl' }
      ),
    },
    {
      id: 'period',
      kind: 'other',
      label: 'A month: a row for each figure that differs, drafts named',
      render: section({
        oldBooks: oldBooksOf(OLD_BOOKS_PERIOD, OLD_BOOKS_MATCHES),
      }),
    },
    {
      id: 'causes',
      kind: 'other',
      label: 'The month with its old journal: the entries that differ',
      render: section({
        oldBooks: oldBooksOf(OLD_BOOKS_CAUSES, OLD_BOOKS_MATCHES),
      }),
    },
    {
      id: 'period-pl',
      kind: 'long',
      label: 'The month in Polish',
      alone: true,
      render: section(
        { oldBooks: oldBooksOf(OLD_BOOKS_PERIOD, OLD_BOOKS_MATCHES) },
        { lang: 'pl' }
      ),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: no Compare again',
      render: section(
        { oldBooks: oldBooksOf(OLD_BOOKS_MATCHES) },
        { as: 'viewer' }
      ),
    },
    {
      id: 'file-gone',
      kind: 'error',
      label: 'Compared again, and the file isn’t there',
      render: section(
        { oldBooks: oldBooksOf(OLD_BOOKS_MATCHES) },
        {
          act: ['[data-test=old-books-again]'],
          again: refused(409, 'CONFLICT', 'The file is gone.', {
            reason: 'FILE_MISSING',
          }),
        }
      ),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No comparison yet',
      render: section({ oldBooks: { comparison: null, comparisons: [] } }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading',
      render: section(WAITING),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It didn’t load',
      render: section(refused(0, 'NETWORK', 'offline')),
    },
  ],
  notApplicable: {
    disabled:
      'Only for the moment while another one is compared again: then the buttons wait.',
  },
});
