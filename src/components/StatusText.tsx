import React from 'react';
import type {
  OrderStatus,
  PaymentStatus,
  RestaurantStatus,
  SubscriptionStatus,
  TableStatus,
} from '../domain/types';

type AnyStatus =
  | OrderStatus
  | PaymentStatus
  | RestaurantStatus
  | SubscriptionStatus
  | TableStatus
  | string;

type StatusColorScheme = 'default' | 'restaurant';

function getStatusColorClass(status: AnyStatus, colorScheme: StatusColorScheme): string {
  switch (status) {
    case 'Active':
    case 'ACTIVE':
    case 'Available':
    case 'Ready':
    case 'Served':
    case 'Completed':
    case 'Paid':
      return 'text-[#087F5B]';
    case 'Pending':
    case 'Awaiting Payment':
    case 'ONBOARDING_PENDING':
    case 'UNDER_REVIEW':
    case 'Setup Pending':
    case 'Preparing':
    case 'Partially Paid':
    case 'Reserved':
    case 'Trial':
    case 'EXPIRING SOON':
      return 'text-amber-700';
    case 'Accepted':
    case 'Occupied':
      return colorScheme === 'restaurant' ? 'text-[#161412]' : 'text-[#172B4D]';
    case 'Suspended':
    case 'SUSPENDED':
    case 'RESTRICTED':
    case 'DISCONNECTED':
    case 'Cancelled':
    case 'Inactive':
    case 'INACTIVE':
    case 'Past Due':
    case 'Overdue':
    case 'Refunded':
      return 'text-red-700';
    default:
      return 'text-slate-700';
  }
}

function getStatusBadgeClass(status: AnyStatus, colorScheme: StatusColorScheme): string {
  switch (status) {
    case 'Active':
    case 'ACTIVE':
    case 'Available':
    case 'Ready':
    case 'Served':
    case 'Completed':
    case 'Paid':
      return 'bg-[#087F5B] text-white border-[#087F5B]';
    case 'EXPIRING SOON':
    case 'Pending':
    case 'Preparing':
    case 'Partially Paid':
    case 'Reserved':
    case 'Awaiting Payment':
    case 'ONBOARDING_PENDING':
    case 'UNDER_REVIEW':
    case 'Setup Pending':
    case 'Trial':
      return 'bg-amber-600 text-white border-amber-600';
    case 'Accepted':
    case 'Occupied':
      return colorScheme === 'restaurant'
        ? 'bg-[#161412] text-white border-[#161412]'
        : 'bg-[#172B4D] text-white border-[#172B4D]';
    case 'INACTIVE':
    case 'Inactive':
    case 'NOT_CONFIGURED':
    case 'DISCONNECTED':
      return 'bg-slate-500 text-white border-slate-500';
    case 'SUSPENDED':
    case 'Suspended':
    case 'RESTRICTED':
    case 'Overdue':
    case 'Past Due':
    case 'Cancelled':
    case 'Refunded':
      return 'bg-[#FF0033] text-white border-[#FF0033]';
    default:
      return colorScheme === 'restaurant'
        ? 'bg-white text-[#161412] border-slate-300'
        : 'bg-white text-[#172B4D] border-slate-300';
  }
}

export const StatusLabel: React.FC<{
  status: AnyStatus;
  badge?: boolean;
  className?: string;
  colorScheme?: StatusColorScheme;
}> = ({ status, badge = false, className = '', colorScheme = 'default' }) => {
  if (badge) {
    return (
      <span
        className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-bold tracking-wide rounded-md border whitespace-nowrap ${getStatusBadgeClass(
          status,
          colorScheme
        )} ${className}`}
      >
        {status}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${getStatusColorClass(
        status,
        colorScheme
      )} ${className}`}
    >
      {status}
    </span>
  );
};

export const VegIndicator: React.FC<{ isVeg: boolean; showText?: boolean }> = ({
  isVeg,
  showText = false,
}) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <span
      className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border shrink-0 ${
        isVeg ? 'border-[#087F5B]' : 'border-red-600'
      }`}
      aria-label={isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${isVeg ? 'bg-[#087F5B]' : 'bg-red-600'}`}
      />
    </span>
    {showText && (
      <span className="text-xs font-medium text-slate-600">
        {isVeg ? 'Veg' : 'Non-Veg'}
      </span>
    )}
  </span>
);
