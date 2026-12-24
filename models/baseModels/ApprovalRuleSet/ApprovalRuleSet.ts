/**
 * Issue 359: one version of the owner's approval rules
 * (agent-tools/approvalRules.ts). Insert-only, as a control's answers are:
 * a change, and "no rules any more", is the next version.
 */
import { Doc } from 'fyo/model/doc';
import { guardControlRecordWrite } from '../ControlFindingAnswer/ControlFindingAnswer';

export class ApprovalRuleSet extends Doc {
  static guardWrite = guardControlRecordWrite(
    'ApprovalRuleSet',
    'versions of the approval rules are'
  );
}
