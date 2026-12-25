/**
 * Issue 328: the end of every refusal to approve a cancel. Leaving it waiting
 * is shorter than asking again, so none of them tells anybody to reject it.
 */
export const leaveCancelWaiting = (step = 'put that right first') =>
  `Nothing was approved. Don't reject it for this: ${step}, then approve this same request.`;
