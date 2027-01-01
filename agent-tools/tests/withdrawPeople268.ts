/**
 * Issue 268: the approver's route as the owner, two approvers and a viewer call
 * it, for the specs of withdrawing. All names are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { makeCredential } from '../../server/credentials';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import type { Company } from './rulesCompany359';
import { TOKEN } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const WHY = { approverKind: 'human', reason: 'wrong payee' };

/** The page's requests, as one person. */
function page(c: Company, token: string, approverId?: string) {
  // A person's sign-in is their company's: the server runs it inside that.
  const ctx = {
    id: 'main',
    fyo: () => c.fyo,
    approverToken: () => TOKEN,
    agentToken: () => undefined,
  };
  const call = async (method: string, id: string, action?: Any, body?: Any) => {
    const { status, payload } = await runInCompany(ctx, () =>
      handleApprovalsRequest(
        {
          ...{ method, id, action, body, query: { items: '1' } },
          headers: { authorization: `Bearer ${token}` },
        },
        { getFyo: () => c.fyo }
      )
    );
    return { status, json: payload as Any };
  };
  return {
    read: async (id: string) => {
      const { json } = await call('GET', id);
      return json.approval ?? json.batch;
    },
    decide: (id: string, decision = 'approve') =>
      call('POST', id, 'decide', {
        ...{ decision, approverKind: 'human', reason: 'checked' },
        approverId: approverId ?? 'human-1',
      }),
    withdraw: (id: string, more: Any = {}) =>
      call('POST', id, 'withdraw', {
        ...WHY,
        approverId: approverId ?? 'human-1',
        ...more,
      }),
    money: (id: string, more: Any) =>
      call('POST', id, 'money', {
        ...{ approverKind: 'human', approverId: approverId ?? 'human-1' },
        ...more,
      }),
  };
}
export async function people(c: Company) {
  const person = async (fullName: string, kind: 'approver' | 'viewer') =>
    (await makeCredential(c.fyo, { kind, fullName }, c.who)).token;
  return {
    owner: page(c, TOKEN),
    an: page(c, await person('An', 'approver'), 'An'),
    binh: page(c, await person('Binh', 'approver'), 'Binh'),
    viewer: page(c, await person('Vy', 'viewer'), 'Vy'),
  };
}
