import { useCallback, useRef, useState } from 'react';
import type { OrderStatus } from '../domain/types';
import { useNotification } from '../components/common/NotificationProvider';

type OrderActionResult = { success: true } | { success: false; error: string };
type UpdateOrder = (
  id: string,
  status: OrderStatus,
  reason?: string,
  options?: { rejectPending?: boolean; waitForServer?: boolean }
) => Promise<OrderActionResult>;

/** Keep each order locked until the server confirms its transition. */
export function useOrderActionGuard(updateOrder: UpdateOrder) {
  const { notify } = useNotification();
  const inFlight = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const run = useCallback(async (
    id: string, status: OrderStatus, reason?: string, options?: { rejectPending?: boolean }
  ): Promise<OrderActionResult> => {
    if (inFlight.current.has(id)) return { success: false, error: 'This order is already being updated.' };
    inFlight.current.add(id);
    setPendingIds(new Set(inFlight.current));
    try {
      const result = await updateOrder(id, status, reason, { ...options, waitForServer: true });
      if (!result.success) {
        notify({ type: 'error', message: result.error, dedupeKey: `order-action:${id}` });
      }
      return result;
    } catch {
      notify({ type: 'error', message: 'The order could not be updated. Please try again.', dedupeKey: `order-action:${id}` });
      return { success: false, error: 'The order could not be updated. Please try again.' };
    } finally {
      inFlight.current.delete(id);
      setPendingIds(new Set(inFlight.current));
    }
  }, [notify, updateOrder]);
  return { run, pendingIds };
}
