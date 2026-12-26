/**
 * #87 3c (lead r170): each open company compares its approver key's id
 * with the one it last ran with and records a replacement (ids only), at
 * every start; milestone v0.4.4 note 2 (agent r173): also when a company
 * is made (the setup page's main, a further company's folder), so its own
 * id is stored before any decision can be copied into its file.
 *
 * A failure is said without the key and doesn't stop the start or the
 * making: the next start compares again.
 *
 * Issue 360: then the copy of the company's passkeys gets what it lacks, as
 * after a crash between a commit and the copy (agent-tools/passkeyCopy.ts).
 */
import { CompanyContext, runInCompany } from '../agent-tools/companyContext';
import { noteApproverKey } from '../agent-tools/approverKeyLog';
import { serialized } from '../agent-tools/invoke';
import { keepPasskeys } from '../agent-tools/passkeyCopy';
import { companies } from './companies';

export async function noteCompanyApproverKey(
  company: CompanyContext
): Promise<void> {
  const fyo = company.fyo();
  if (!fyo) return;
  try {
    const id = await runInCompany(company, () =>
      serialized(() => noteApproverKey(fyo, company.approverToken()))
    );
    if (id)
      console.log(
        `[pacioli] ${company.id}: the approver key was replaced since the last start; recorded as ${id}`
      );
  } catch (e) {
    console.error(
      `[pacioli] ${
        company.id
      }: the approver key's id could not be compared or stored (${
        e instanceof Error ? e.name : 'error'
      }); it is compared again at the next start`
    );
  }
  await runInCompany(company, () => serialized(() => keepPasskeys(fyo)));
}

/** Every open company, one after the other. */
export async function noteApproverKeys(): Promise<void> {
  for (const company of companies()) await noteCompanyApproverKey(company);
}
