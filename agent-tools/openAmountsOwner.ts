/**
 * Issue 416: the owner's word on an invoice from Frappe Books that showed
 * another amount open than was owed (openAmountsList.ts). It puts the invoice
 * aside, or takes that back; nothing is posted and no document changes. One
 * approver action and one AuditRecord tied to it for each, in one transaction.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { CopyAct } from './companyCopy';
import { validationError } from './errors';
import {
  aboutOf,
  OPEN_AMOUNT_ANSWERED,
  OPEN_AMOUNT_ANSWERS,
  OpenAmountAnswer,
  OpenAmountOnList,
  openAmountsToLookAt,
} from './openAmountsList';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';

export async function answerOpenAmounts(
  fyo: Fyo,
  body: Record<string, unknown>,
  by: CopyAct
): Promise<OpenAmountOnList[]> {
  const asked = Array.isArray(body.invoices) ? (body.invoices as Asked[]) : [];
  if (!asked.length) throw refused('invoices', 'the invoices that it is about');
  const answer = body.answer as OpenAmountAnswer;
  const list = await openAmountsToLookAt(fyo, { answered: true });
  // Every one is looked at before the first is written.
  const its = asked.map((one) => {
    const invoice = list.find(
      (n) => n.schemaName === one?.schemaName && n.name === one?.name
    );
    if (!invoice)
      throw refused('invoices', `${String(one?.name)} isn't on the list`);
    const can: readonly OpenAmountAnswer[] = invoice.answer
      ? ['open']
      : OPEN_AMOUNT_ANSWERS[invoice.state];
    // The state that the owner saw: it may be another by now.
    if (one.state !== invoice.state || !can.includes(answer))
      throw refused(
        one.state !== invoice.state ? 'invoices' : 'answer',
        `${invoice.name} is ${invoice.state} now: ${can.join(' or ')}`
      );
    return invoice;
  });
  if (new Set(its).size !== its.length)
    throw refused('invoices', 'an invoice is there twice');
  await withDbTransaction(fyo, async () => {
    for (const one of its) await record(fyo, one, answer, by);
  });
  return openAmountsToLookAt(fyo, { answered: true });
}

interface Asked {
  schemaName?: unknown;
  name?: unknown;
  state?: unknown;
}

const refused = (field: string, message: string) =>
  validationError([{ field, message: `${message}. Nothing was saved.` }]);

async function record(
  fyo: Fyo,
  its: OpenAmountOnList,
  answer: OpenAmountAnswer,
  by: CopyAct
) {
  const said = { state: its.state, about: aboutOf(its), answer };
  const actionId = await recordApproverAction(fyo, {
    action: OPEN_AMOUNT_ANSWERED,
    ...by,
    detail: { schemaName: its.schemaName, name: its.name, ...said },
  });
  await fyo.doc
    .getNewDoc(ModelNameEnum.AuditRecord, {
      name: `approver-action:${actionId}#${its.name}`,
      run: `approver-action:${actionId}`,
      source: OPEN_AMOUNT_ANSWERED,
      kind: 'OutstandingChanged',
      referenceType: APPROVER_ACTION,
      referenceName: actionId,
      targetType: its.schemaName,
      targetName: its.name,
      before: JSON.stringify(its.answer ?? null),
      after: JSON.stringify({ ...said, by: by.approverId, reason: by.reason }),
      note: `${OPEN_AMOUNT_ANSWERED} by ${by.approverId} (owner): ${by.reason}`,
    })
    .sync();
}
