/**
 * Issue 328: the end of every refusal to approve a cancel. A rejected cancel
 * can't be asked for again, so none of them may tell anybody to reject it.
 */
export const leaveCancelWaiting = (step = 'put that right first') =>
  `Nothing was approved. Don't reject it for this: ${step}, then approve this same request.`;
