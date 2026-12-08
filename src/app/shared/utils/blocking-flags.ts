/**
 * The sub-status flags that lock a device's status. kit-info disables the status radios while ANY
 * of them is ticked; the Update Scanner and Bulk Update honour the same rule so a flagged device
 * is never moved somewhere its flag can no longer be unticked (#449).
 */
export const BLOCKING_FLAGS = [
  'wipeFailed',
  'installationOfOSFailed',
  'needsFurtherInvestigation',
  'needsSparePart',
  'lockedToUser',
] as const;

export function hasBlockingFlag(subStatus: Record<string, any> | null | undefined): boolean {
  return !!subStatus && BLOCKING_FLAGS.some(flag => !!subStatus[flag]);
}
