/**
 * Pacioli (issue 472): the drafts of a shipment or goods receipt made from an
 * invoice ask first about units that a credit or debit note took off. The
 * books don't tell a note for goods from one that only lowered the price, so
 * nothing comes off by itself: one number for each item, from the Human.
 */
import type { Doc } from 'fyo/model/doc';
import { creditedUnits } from 'models/inventory/creditedUnits';
import type { CreditedUnits } from 'models/inventory/creditedUnits';
import { creditedLines, unitsByLine } from 'models/inventory/creditedLines';
import type { CreditedLines } from 'models/inventory/creditedLines';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';
import { apartOf, backOf } from './creditedBeforeSent';
import { s } from './spec';

const FIELD = 'creditedNotSent';
const q = (n: number) => Number(n.toFixed(6));

export interface NotSentAnswer {
  item: string;
  units: number;
  line?: number;
}
/** What the draft doesn't have, and the line that it came off. */
export interface LeftOff {
  item: string;
  units: number;
  line: number;
}

export const creditedNotSentInput = (isReceipt: boolean) => ({
  [FIELD]: s.optional(
    s.array(
      s.object({
        item: s.string({ max: 140, description: 'As details.unclear has it.' }),
        units: s.quantity(
          `How many of the ${
            isReceipt
              ? "debited units aren't to come any more: they never came, or went back already and won't be replaced"
              : 'credited units are not to be sent, or not again'
          }, in the item's stock unit, from 0 to its \`atMost\`. 0: the note only lowered the price, or ${
            isReceipt
              ? 'all of them came and none went back, the debited ones still have to go back, or the ones that went back are replaced'
              : 'they are sent all the same, the credited ones still have to come back, or the ones that came back are sent again'
          }.`,
          true
        ),
        line: s.optional(
          s.int({
            min: 1,
            description:
              'Only where the Human said which line they are of: its `line` in details.unclear. One entry for each line then.',
          })
        ),
      }),
      {
        description:
          "The Human's answer when the call was refused with ASK_IF_CREDITED (issue 472): one number for each item in details.unclear. The draft is made without those units. Never answer it yourself: the books don't say what the note was for.",
      }
    )
  ),
});

function refusal(
  linkCode: string,
  message: string,
  unclear: ReturnType<typeof unclearOf>[]
): AgentToolError {
  return new AgentToolError('VALIDATION_ERROR', `${FIELD}: ${message}`, {
    field: FIELD,
    linkCode,
    unclear,
    issues: [{ field: FIELD, message }],
  });
}

interface Open extends CreditedUnits {
  of: CreditedLines;
}
const unclearOf = (u: Open) => ({
  ...{ item: u.item, credited: u.credited, notSentYet: u.units },
  ...{ atLeast: 0, atMost: u.asked, notes: u.notes },
  ...backOf(u),
  ...apartOf(u.of),
});

/** The Human's units by line of the draft. */
function linesGiven(u: Open, its: NotSentAnswer[]) {
  const units = q(its.reduce((n, a) => n + a.units, 0));
  if (!units) return new Map<number, number>();
  if (its.every((a) => a.line === undefined)) return unitsByLine(u.of, units);
  return new Map(its.map((a) => [a.line!, a.units]));
}

/** What an answer has wrong about its item, or null. */
function wrongOf(open: Open[], answers: NotSentAnswer[]): string | null {
  for (const a of answers) {
    const u = open.find((o) => o.item === a.item);
    if (!u)
      return `nothing is asked about ${a.item}${
        open.length
          ? `, only about ${open.map((o) => o.item).join(', ')}`
          : ': leave the field out'
      }`;
    const its = answers.filter((x) => x.item === a.item);
    if (its.filter((x) => x.line === a.line).length > 1)
      return `${a.item} is there twice: one number each`;
    if (a.line === undefined) {
      if (its.length > 1) return `each entry of ${a.item} needs its line`;
      continue;
    }
    const l = u.of.lines.find((x) => x.line === a.line);
    if (!l || a.units > l.units)
      return `line ${a.line} has ${l ? `only ${l.units}` : 'no'} ${a.item}`;
  }
  return null;
}

/** On the draft as it was made, before it is kept. Refuses, or takes off. */
export async function settleCredited(
  doc: Doc,
  answers: NotSentAnswer[] | undefined
): Promise<LeftOff[]> {
  const isReceipt = doc.schemaName === ModelNameEnum.PurchaseReceipt;
  const open: Open[] = [];
  for (const u of await creditedUnits(doc))
    open.push({ ...u, of: await creditedLines(doc, u) });
  const unclear = open.map(unclearOf);
  const given = answers ?? [];
  const answersTo = (u: Open) => given.filter((a) => a.item === u.item);
  const not = wrongOf(open, given);
  if (not) throw refusal('NOT_ON_IT', not, unclear);
  const wrong = open.filter((u) => {
    const its = answersTo(u);
    return !its.length || q(its.reduce((n, a) => n + a.units, 0)) > u.asked;
  });
  if (wrong.length)
    throw refusal(
      'ASK_IF_CREDITED',
      `${wrong
        .map(
          (u) =>
            `${u.credited} ${u.item} were ${
              isReceipt ? 'debited' : 'credited'
            } (${u.notes.join(', ')}), and ${u.units} ${
              isReceipt ? "haven't come in" : "aren't sent"
            } yet. Ask the Human how many of the ${
              isReceipt
                ? "debited ones aren't to come any more"
                : 'credited ones are not to be sent'
            }${
              u.back.units > 0
                ? `. ${u.back.units} ${
                    isReceipt ? 'went back' : 'came back'
                  } already (${u.back.returns.join(
                    ', '
                  )}): count those of them ${
                    isReceipt
                      ? "that were debited and won't be replaced"
                      : "that were credited and won't be sent again"
                  }`
                : ''
            }: from 0 (the note only lowered the price, or ${
              u.back.units > 0
                ? isReceipt
                  ? 'the ones that went back are replaced'
                  : 'the ones that came back are sent again'
                : isReceipt
                ? 'all came, or they came earlier and still have to go back'
                : 'they are sent all the same, or were sent earlier and still have to come back'
            }) to ${u.asked}`
        )
        .join(
          '. '
        )}. Then call again with a new idempotencyKey and ${FIELD}: [${open
        .map((u) => `{ item: ${JSON.stringify(u.item)}, units }`)
        .join(', ')}]. Nothing was drafted`,
      unclear
    );
  const leftOff: LeftOff[] = [];
  const untold: string[] = [];
  for (const u of open) {
    const its = linesGiven(u, answersTo(u));
    if (!its) untold.push(u.item);
    for (const [line, units] of its ?? [])
      if (units > 0) leftOff.push({ item: u.item, units, line });
  }
  if (untold.length)
    throw refusal(
      'ASK_WHICH_LINE',
      `the lines of ${untold.join(
        ', '
      )} differ, and the books don't say of which ones these units are. Ask the Human, with the lines in details.unclear. Then call again with a new idempotencyKey and each line's own number: { item, units, line }. Nothing was drafted`,
      unclear
    );
  if (!leftOff.length) return [];
  const rows = () => (doc.items ?? []) as Doc[];
  for (const { line, units } of leftOff) {
    const row = rows()[line - 1];
    await row.set('quantity', q(Number(row.quantity) - units));
  }
  if (rows().every((r) => !Number(r.quantity)))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `invoice: nothing is left to ${
        isReceipt ? 'receive' : 'send'
      } then, so nothing was drafted. That is right as it is`,
      { field: 'invoice', linkCode: 'NOTHING_TO_TRANSFER' }
    );
  for (let i = rows().length - 1; i >= 0; i--)
    if (!Number(rows()[i].quantity)) await doc.remove('items', i);
  await doc.sync();
  return leftOff.sort((a, b) => a.line - b.line);
}
