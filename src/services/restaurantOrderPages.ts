export const RESTAURANT_ORDER_PAGE_SIZE = 100;
const MAX_ACTIVE_PAGES = 20;

type OrderPage = { items: Array<{ id: string; createdAt: string }>; total: number };
type ReadPage = (activeOnly: boolean, offset: number) => Promise<OrderPage>;
type UnpaidPage = OrderPage & { filter?: string };

/** Older servers may ignore the new filter. Never treat that result as complete. */
export async function readUnpaidOrderPages(read: (offset: number) => Promise<UnpaidPage>, pageCount: number) {
  const first = await read(0);
  if (first.filter !== 'unpaid') return { items: [], supported: false, hasMore: false };
  const pages = [first];
  for (let start = 1; start < pageCount; start += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, pageCount - start) }, (_, i) =>
      read((start + i) * RESTAURANT_ORDER_PAGE_SIZE)));
    if (batch.some(page => page.filter !== 'unpaid')) return { items: [], supported: false, hasMore: false };
    pages.push(...batch);
  }
  const byId = new Map(pages.flatMap(page => page.items).map(order => [order.id, order]));
  return { items: [...byId.values()], supported: true, hasMore: first.total > pageCount * RESTAURANT_ORDER_PAGE_SIZE };
}

/** Include the kitchen queue even when newer, completed orders fill the history page. */
export async function readRestaurantOrderPages(read: ReadPage, historyPages: number) {
  const [recent, active] = await Promise.all([read(false, 0), read(true, 0)]);
  const activePages = Math.min(MAX_ACTIVE_PAGES, Math.ceil(active.total / RESTAURANT_ORDER_PAGE_SIZE));
  const remaining = [
    ...Array.from({ length: Math.max(0, historyPages - 1) }, (_, i) => ({ active: false, page: i + 1 })),
    ...Array.from({ length: Math.max(0, activePages - 1) }, (_, i) => ({ active: true, page: i + 1 })),
  ];
  const pages: OrderPage[] = [recent, active];
  // Keep large histories and queues from issuing a burst of requests on reconnect.
  for (let i = 0; i < remaining.length; i += 4) {
    pages.push(...await Promise.all(remaining.slice(i, i + 4).map(({ active, page }) =>
      read(active, page * RESTAURANT_ORDER_PAGE_SIZE))));
  }
  const byId = new Map<string, OrderPage['items'][number]>();
  for (const page of pages) for (const order of page.items) byId.set(order.id, order);
  return {
    items: [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    hasOlderOrders: recent.total > historyPages * RESTAURANT_ORDER_PAGE_SIZE,
    activeQueueTruncated: active.total > MAX_ACTIVE_PAGES * RESTAURANT_ORDER_PAGE_SIZE &&
      recent.total > historyPages * RESTAURANT_ORDER_PAGE_SIZE,
  };
}
