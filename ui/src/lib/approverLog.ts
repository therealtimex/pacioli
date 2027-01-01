import { pack } from '../locales';

/**
 * Settings' approver actions log: an action's words. Sweep 12-19 (set3
 * FU 2): every action the server logs has words in the three languages
 * (ui/tests/testApproverLogWords1219 reads the writers' action names from
 * the source); an action without them, from a newer server, shows its code.
 * The rows with their own words (a change, the key, the time zone, …) are
 * Settings.vue's.
 */
export function approverActionWords(
  action: string,
  detail: Record<string, unknown> | null | undefined,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const key = `settings.log.action.${action}`;
  if (!(key in pack('en').messages)) return action;
  const d = detail ?? {};
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  // Issue 363: which way the owner set it.
  if (action === 'set_agent_key_always' && ['on', 'off'].includes(str(d.after)))
    return t(`settings.log.agentKeyAlways.${str(d.after)}`);
  // Issue 470: the owner signs it by these words.
  const its = (d.answered as { reviewed?: Record<string, unknown> } | undefined)
    ?.reviewed;
  const say = str(its?.say);
  if (
    action === 'answer_vat_filed' &&
    ['never', 'checked', 'open'].includes(say)
  )
    return t(`settings.log.entryReviewed.${say}`, {
      entry: str(its?.of).replace(/^JournalEntry\//, ''),
      period: str(its?.period),
    });
  return t(key, {
    name:
      str(d.fullName) ||
      str(d.name) ||
      // Issue 376: the acts on a copy's mark record it as it was and is.
      str((d.after as { name?: unknown } | null)?.name) ||
      str(d.cashier) ||
      str(d.party) ||
      str(d.budget) ||
      // Issue 310: never with the address.
      str(d.person) ||
      // Issue 268: the approval that was withdrawn, or the payment whose
      // money is answered for.
      str(d.approval) ||
      str((d.document as { name?: unknown } | null)?.name),
    id: str(d.id) || str(d.company) || str(d.cashier),
  });
}
