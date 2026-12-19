export type SubscriptionPlan = 'Basic' | 'Professional' | 'Enterprise';
export type BillingCycle = 'Monthly' | 'Annual';
export type SubscriptionStatus = 'ACTIVE' | 'INACTIVE' | 'EXPIRING SOON' | 'SUSPENDED';
export type SubscriptionPaymentStatus = 'Paid' | 'Pending' | 'Overdue';
export type RestaurantStatus = 'Active' | 'Inactive' | 'Setup Pending' | 'Suspended';

export type TableStatus = 'Available' | 'Occupied' | 'Reserved';

export type OrderStatus =
  | 'Awaiting Payment'
  | 'Pending'
  | 'Accepted'
  | 'Preparing'
  | 'Ready'
  | 'Served'
  | 'Completed'
  | 'Cancelled';

export type MerchantOnboardingStatus =
  | 'NOT_CONFIGURED'
  | 'ONBOARDING_PENDING'
  | 'UNDER_REVIEW'
  | 'ACTIVE'
  | 'RESTRICTED'
  | 'SUSPENDED'
  | 'DISCONNECTED';

export interface RestaurantPaymentConfigSummary {
  restaurantId?: string;
  restaurantName?: string;
  restaurantSlug?: string;
  provider: 'RAZORPAY';
  gatewayConfiguredOnServer?: boolean;
  customerOnlinePaymentsEnabled?: boolean;
  linkedAccountId: string | null;
  onboardingStatus: MerchantOnboardingStatus;
  onlinePaymentEnabled: boolean;
  payAtRestaurantEnabled?: boolean;
  platformSuspended: boolean;
  suspensionReason?: string | null;
  isOnlineCheckoutReady?: boolean;
  availablePaymentMethods?: string[];
  unavailableReason?: string | null;
  legalBusinessName?: string | null;
  businessType?: string | null;
  panLast4?: string | null;
  gstin?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  bankBeneficiaryName?: string | null;
  bankAccountLast4?: string | null;
  bankIfsc?: string | null;
  pendingRequirements?: unknown[];
  connectionError?: string | null;
  tncAccepted?: boolean;
  tncAcceptedAt?: string | null;
  platformFeeBps?: number;
  settlementHoldHours?: number;
  lastVerifiedAt?: string | null;
  lastPaymentSuccessAt?: string | null;
  disconnectedAt?: string | null;
  verifiedOnlineVolume?: string;
  verifiedPaymentCount?: number;
  auditLogs?: Array<{
    id: string;
    action: string;
    previousValue?: Record<string, unknown> | null;
    newValue?: Record<string, unknown> | null;
    createdAt: string;
    actor?: { id: string; displayName: string; email: string } | null;
  }>;
}

export interface RestaurantPaymentTransaction {
  id: string;
  orderId: string;
  orderNumber?: string | null;
  orderStatus?: string | null;
  customerName?: string | null;
  provider: string;
  method: string;
  status: string;
  amount: string;
  currency: string;
  providerOrderRef?: string | null;
  providerPaymentRef?: string | null;
  linkedAccountId?: string | null;
  providerTransferRef?: string | null;
  transferAmount?: string | null;
  platformFeeAmount?: string | null;
  transferStatus: string;
  settlementStatus?: string | null;
  providerSettlementId?: string | null;
  failureReason?: string | null;
  verifiedAt?: string | null;
  settledAt?: string | null;
  createdAt: string;
}

export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Online Payment';
export type OrderCheckoutPaymentMethod = 'Online Payment' | 'Pay at Restaurant';
export type PaymentStatus = 'Pending' | 'Partially Paid' | 'Paid' | 'Refunded';

export type FieldRequirement = 'Optional' | 'Mandatory';

export interface SubscriptionInvoice {
  id: string;
  date: string;
  description: string;
  amountInr: number;
  billingCycle: BillingCycle;
  status: SubscriptionPaymentStatus;
}

export interface Branch {
  id: string;
  restaurantId: string;
  name: string;
  address: string;
  city: string;
  phone: string;
  isMain: boolean;
}

export interface CustomerVerificationSettings {
  guestOrderingEnabled: boolean;
  customerNameRequirement: FieldRequirement;
  mobileNumberRequirement: FieldRequirement;
  otpVerificationEnabled: boolean;
  waiterApprovalRequired: boolean;
}

export interface RestaurantSettings {
  operatingHours: string;
  taxRatePercent: number;
  taxLabel: string;
  currencySymbol: string;
  currencyCode: string;
  autoAcceptOrders: boolean;
  estimatedPrepBufferMin: number;
  welcomeMessage: string;
  payAtRestaurantEnabled: boolean;
  customerSettings: CustomerVerificationSettings;
}

export interface Restaurant {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  logoText: string;
  logoColor: string;
  logoImageUrl?: string;
  businessType: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  subscriptionPlan: SubscriptionPlan;
  billingCycle: BillingCycle;
  subscriptionStartDate: string;
  subscriptionExpiryDate: string;
  subscriptionStatus: SubscriptionStatus;
  subscriptionPaymentStatus: SubscriptionPaymentStatus;
  monthlyPriceInr: number;
  customMonthlyPriceInr: number;
  customAnnualPriceInr: number;
  hasCustomPricing?: boolean;
  subscriptionBillingHistory: SubscriptionInvoice[];
  status: RestaurantStatus;
  registeredAt: string;
  inviteToken: string;
  inviteSetupCompleted: boolean;
  mustChangePassword?: boolean;
  emailVerified?: boolean;
  branches: Branch[];
  settings: RestaurantSettings;
  paymentConfig?: RestaurantPaymentConfigSummary | null;
  analytics?: {
    tableCount: number;
    orderCount: number;
    orderRevenue: number;
  };
}

export interface CustomizationChoice {
  id: string;
  label: string;
  priceDelta: number;
}

export interface CustomizationGroup {
  id: string;
  name: string;
  type: 'single' | 'multiple';
  required: boolean;
  choices: CustomizationChoice[];
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  category: string;
  isVeg: boolean;
  available: boolean;
  prepTimeMinutes: number;
  customizations: CustomizationGroup[];
}

export interface DiningTable {
  id: string;
  restaurantId: string;
  branchId: string;
  tableNumber: string;
  section: string;
  capacity: number;
  status: TableStatus;
  qrVersion: number;
  qrGeneratedAt: string;
}

export interface SelectedCustomization {
  groupId: string;
  groupName: string;
  choiceId: string;
  choiceLabel: string;
  priceDelta: number;
}

export interface CartItem {
  cartItemId: string;
  menuItemId: string;
  name: string;
  imageUrl: string;
  basePrice: number;
  isVeg: boolean;
  prepTimeMinutes: number;
  quantity: number;
  selectedCustomizations: SelectedCustomization[];
  specialInstructions: string;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  basePrice: number;
  unitPrice: number;
  quantity: number;
  isVeg: boolean;
  selectedCustomizations: SelectedCustomization[];
  specialInstructions: string;
}

export interface OrderStatusHistoryEntry {
  id?: string;
  fromStatus?: string | null;
  toStatus: string;
  reason?: string | null;
  createdAt: string;
}

export interface Order {
  id: string;
  orderNumber?: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantLogoUrl?: string | null;
  branchId: string;
  tableId: string;
  tableNumber: string;
  customerSessionId: string;
  customerName?: string;
  customerPhone?: string;
  otpVerified?: boolean;
  items: OrderItem[];
  subtotal: number;
  discountAmount?: number;
  taxRatePercent: number;
  taxAmount: number;
  totalAmount: number;
  status: OrderStatus;
  backendStatus?: string;
  cancellationReason?: string;
  statusHistory?: OrderStatusHistoryEntry[];
  paymentStatus: PaymentStatus;
  hasFailedPayment?: boolean;
  paidAmount?: number;
  remainingBalance?: number;
  refundedAmount?: number;
  hasReconciliationExcess?: boolean;
  excessAmount?: number;
  orderPaymentMethod?: OrderCheckoutPaymentMethod;
  onlinePaymentRef?: string;
  billId?: string;
  estimatedPrepMinutes: number;
  hasExplicitPrepEstimate?: boolean;
  estimateUpdatedAt?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  receiptNumber: string;
  restaurantId: string;
  branchId: string;
  tableNumber: string;
  mode: 'individual' | 'combined';
  orderIds: string[];
  customerSummary: string;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  createdAt: string;
}

export interface PlatformActivity {
  id: string;
  timestamp: string;
  restaurantName: string;
  action: string;
  detail: string;
}

export interface SubscriptionPlanConfig {
  name: SubscriptionPlan;
  audience: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  maxBranches: number;
  maxTables: number;
  features: string[];
}

export interface PlatformSettings {
  defaultCurrencyCode: 'INR' | 'USD' | 'EUR';
  defaultCurrencySymbol: string;
  defaultTaxRate: number;
}

export interface ServeQRState {
  planCatalog: SubscriptionPlanConfig[];
  restaurants: Restaurant[];
  categoriesByRestaurant: Record<string, string[]>;
  menuItems: MenuItem[];
  tables: DiningTable[];
  orders: Order[];
  bills: Bill[];
  activities: PlatformActivity[];
  nextOrderSeq: number;
  nextRestaurantSeq: number;
  nextBillSeq: number;
}
