export const RealtimeRooms = {
  restaurantAdmin: (restaurantId: string) => `restaurant:${restaurantId}:admin`,
  restaurantKitchen: (restaurantId: string) => `restaurant:${restaurantId}:kitchen`,
  restaurantGuests: (restaurantId: string) => `restaurant:${restaurantId}:guests`,
  branchKitchen: (branchId: string) => `branch:${branchId}:kitchen`,
  branchGuests: (branchId: string) => `branch:${branchId}:guests`,
  guestSession: (guestSessionId: string) => `guest-session:${guestSessionId}`,
  order: (orderId: string) => `order:${orderId}`,
  user: (userId: string) => `user:${userId}`,
  session: (sessionId: string) => `session:${sessionId}`,
  superAdmin: () => 'platform:super-admin',
} as const;
