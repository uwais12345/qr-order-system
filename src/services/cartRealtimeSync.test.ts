import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileCartWithLiveMenu } from './cartRealtimeSync';
import type { CartItem, MenuItem } from '../domain/types';

function makeMenuItem(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    id: 'item-1',
    restaurantId: 'rst-1',
    name: 'Chicken Biryani',
    description: 'Fragrant rice dish',
    category: 'Biryani',
    price: 320,
    isVeg: false,
    available: true,
    prepTimeMinutes: 15,
    imageUrl: '/assets/biryani.jpg',
    customizations: [
      {
        id: 'grp-size',
        name: 'Portion',
        type: 'single',
        required: true,
        choices: [
          { id: 'opt-reg', label: 'Regular', priceDelta: 0 },
          { id: 'opt-jumbo', label: 'Jumbo', priceDelta: 120 },
        ],
      },
    ],
    ...overrides,
  };
}

function makeCartItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    cartItemId: 'ci-1',
    menuItemId: 'item-1',
    name: 'Chicken Biryani',
    imageUrl: '/assets/biryani.jpg',
    isVeg: false,
    basePrice: 320,
    quantity: 1,
    prepTimeMinutes: 15,
    specialInstructions: '',
    selectedCustomizations: [
      {
        groupId: 'grp-size',
        groupName: 'Portion',
        choiceId: 'opt-jumbo',
        choiceLabel: 'Jumbo',
        priceDelta: 120,
      },
    ],
    ...overrides,
  };
}

test('reconcileCartWithLiveMenu flags Sold Out items and clears block when marked Available again', () => {
  const cart = [makeCartItem()];

  const soldOutResult = reconcileCartWithLiveMenu(cart, [makeMenuItem({ available: false })]);
  assert.equal(soldOutResult.unavailableItems.length, 1);
  assert.equal(soldOutResult.hasBlockingIssues, true);

  const availableAgainResult = reconcileCartWithLiveMenu(cart, [makeMenuItem({ available: true })]);
  assert.equal(availableAgainResult.unavailableItems.length, 0);
  assert.equal(availableAgainResult.hasBlockingIssues, false);
});

test('reconcileCartWithLiveMenu detects menu item & modifier price updates and updates cart pricing', () => {
  const cart = [makeCartItem()];
  const updatedMenuItem = makeMenuItem({
    price: 360,
    customizations: [
      {
        id: 'grp-size',
        name: 'Portion',
        type: 'single',
        required: true,
        choices: [
          { id: 'opt-reg', label: 'Regular', priceDelta: 0 },
          { id: 'opt-jumbo', label: 'Jumbo', priceDelta: 150 },
        ],
      },
    ],
  });

  const result = reconcileCartWithLiveMenu(cart, [updatedMenuItem]);
  assert.equal(result.priceChanges.length, 1);
  assert.equal(result.priceChanges[0].previousBasePrice, 320);
  assert.equal(result.priceChanges[0].currentBasePrice, 360);
  assert.equal(result.priceChanges[0].previousDeltaTotal, 120);
  assert.equal(result.priceChanges[0].currentDeltaTotal, 150);
  assert.equal(result.updatedCart[0].basePrice, 360);
  assert.equal(result.updatedCart[0].selectedCustomizations[0].priceDelta, 150);
  assert.equal(result.hasBlockingIssues, true);
});

test('reconcileCartWithLiveMenu flags deleted menu items and removed modifier options', () => {
  const cart = [makeCartItem()];

  const deletedItemResult = reconcileCartWithLiveMenu(cart, []);
  assert.equal(deletedItemResult.unavailableItems.length, 1);
  assert.match(deletedItemResult.unavailableItems[0].reason, /removed/i);

  const removedOptMenu = makeMenuItem({
    customizations: [
      {
        id: 'grp-size',
        name: 'Portion',
        type: 'single',
        required: true,
        choices: [{ id: 'opt-reg', label: 'Regular', priceDelta: 0 }],
      },
    ],
  });
  const removedOptResult = reconcileCartWithLiveMenu(cart, [removedOptMenu]);
  assert.equal(removedOptResult.unavailableItems.length, 1);
  assert.match(removedOptResult.unavailableItems[0].reason, /options/i);
});
