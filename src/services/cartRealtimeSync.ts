import type { CartItem, MenuItem } from '../domain/types';

export interface CartUnavailableNotice {
  cartItemId: string;
  name: string;
  reason: string;
}

export interface CartPriceChangeNotice {
  cartItemId: string;
  name: string;
  previousBasePrice: number;
  currentBasePrice: number;
  previousDeltaTotal: number;
  currentDeltaTotal: number;
}

export interface CartReconciliationResult {
  unavailableItems: CartUnavailableNotice[];
  priceChanges: CartPriceChangeNotice[];
  updatedCart: CartItem[];
  hasBlockingIssues: boolean;
}

/**
 * Reconciles a customer's cart against the latest live MenuItem list
 * received via Socket.IO `menu:updated` or API refetch.
 */
export function reconcileCartWithLiveMenu(
  cart: CartItem[],
  menuItems: MenuItem[]
): CartReconciliationResult {
  const byId = new Map<string, MenuItem>();
  for (const item of menuItems) {
    byId.set(item.id, item);
  }

  const unavailableItems: CartUnavailableNotice[] = [];
  const priceChanges: CartPriceChangeNotice[] = [];
  const updatedCart: CartItem[] = [];

  for (const ci of cart) {
    const liveItem = byId.get(ci.menuItemId);
    if (!liveItem) {
      unavailableItems.push({
        cartItemId: ci.cartItemId,
        name: ci.name,
        reason: 'This item was removed from the menu.',
      });
      updatedCart.push(ci);
      continue;
    }

    if (!liveItem.available) {
      unavailableItems.push({
        cartItemId: ci.cartItemId,
        name: liveItem.name,
        reason: 'Marked Sold Out by the kitchen.',
      });
    }

    let modifierRemovedOrUnavailable = false;
    const nextCustomizations = ci.selectedCustomizations.map((sc) => {
      const liveGroup = liveItem.customizations.find((g) => g.id === sc.groupId);
      const liveChoice = liveGroup?.choices.find((c) => c.id === sc.choiceId);
      if (!liveChoice) {
        modifierRemovedOrUnavailable = true;
        return sc;
      }
      return {
        ...sc,
        choiceLabel: liveChoice.label,
        priceDelta: liveChoice.priceDelta,
      };
    });

    if (modifierRemovedOrUnavailable && liveItem.available) {
      unavailableItems.push({
        cartItemId: ci.cartItemId,
        name: liveItem.name,
        reason: 'One or more selected options are no longer available.',
      });
    }

    const prevDelta = ci.selectedCustomizations.reduce((s, c) => s + c.priceDelta, 0);
    const currDelta = nextCustomizations.reduce((s, c) => s + c.priceDelta, 0);

    if (ci.basePrice !== liveItem.price || prevDelta !== currDelta) {
      priceChanges.push({
        cartItemId: ci.cartItemId,
        name: liveItem.name,
        previousBasePrice: ci.basePrice,
        currentBasePrice: liveItem.price,
        previousDeltaTotal: prevDelta,
        currentDeltaTotal: currDelta,
      });
    }

    updatedCart.push({
      ...ci,
      name: liveItem.name,
      imageUrl: liveItem.imageUrl,
      basePrice: liveItem.price,
      selectedCustomizations: nextCustomizations,
    });
  }

  return {
    unavailableItems,
    priceChanges,
    updatedCart,
    hasBlockingIssues: unavailableItems.length > 0 || priceChanges.length > 0,
  };
}
