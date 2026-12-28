/**
 * Issue 414: the owner's name can't become the name that a viewer or cashier
 * signs in with. A name stands for one user, so after it neither of them
 * would sign in with a password. The other way round, making a user refuses
 * the owner's name already. A named approver's name is refused where the
 * name is set (`setOwnerApproverName`).
 */
import type { Fyo } from 'fyo';
import { liveCashiers, loadCashiers } from './cashierCredential';
import { AgentToolError } from './errors';
import { loadPersonCredentials, signedPersons } from './personCredential';
import { ownerApproverName, samePrincipal } from './selfApproval';
import { ownerKey } from './signInSignature';
import { accountOf, loadUsers } from './signInUsers';

/** `field`: the field the refusal names. */
export async function assertOwnerNameFree(
  fyo: Fyo,
  name: string,
  field: string
): Promise<void> {
  const key = ownerKey(fyo)?.token;
  if (!key) return;
  // The name it has already changes nothing: an odd file stays as it is.
  if (samePrincipal(await ownerApproverName(fyo), name)) return;
  await loadUsers(fyo);
  await loadPersonCredentials(fyo);
  await loadCashiers(fyo);
  const people = [
    ...signedPersons(fyo, key)
      .filter((p) => p.kind === 'viewer')
      .map((p) => ({ ...p, kind: 'viewer' })),
    ...liveCashiers(fyo, key)
      .filter((c) => c.isSigned)
      .map((c) => ({ ...c, kind: 'cashier' })),
  ];
  const user = people.find(
    (p) => samePrincipal(p.fullName, name) && accountOf(fyo, key, p.id)
  );
  if (user)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${field}: ${user.fullName} signs in here already, as a ${user.kind}: each name signs in one person. Give yourself another name, such as with a second name. Nothing was changed.`,
      { field, reason: 'taken' }
    );
}
