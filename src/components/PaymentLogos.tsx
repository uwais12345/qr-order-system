import React from 'react';

// Official UPI Logo
export const UpiLogo: React.FC<{ className?: string }> = ({ className = 'h-3.5' }) => (
  <svg
    viewBox="0 0 48 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="UPI"
  >
    <path
      d="M17.5 4.5L12 19.5H8.2L13.7 4.5H17.5Z"
      fill="#097939"
    />
    <path
      d="M20.5 4.5L15 19.5H18.8L24.3 4.5H20.5Z"
      fill="#ED752E"
    />
    <path
      d="M29.5 4.5H25.7L23 11.8L24.5 15.5L29.5 4.5Z"
      fill="#097939"
    />
    <path
      d="M34.8 4.5H30.5L25.8 19.5H29.6L34.8 4.5Z"
      fill="#ED752E"
    />
    <path
      d="M40.5 4.5H36.7L31.2 19.5H35L40.5 4.5Z"
      fill="#097939"
    />
  </svg>
);

// Official Razorpay Logo Mark
export const RazorpayBadge: React.FC<{ className?: string }> = ({ className = 'h-4' }) => (
  <svg
    viewBox="0 0 120 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Secured by Razorpay"
  >
    <path
      d="M14.2 2.5L4.8 16.2H12.6L8.5 25.5L22.2 11.2H14.5L18.4 2.5H14.2Z"
      fill="#0C2340"
    />
    <path
      d="M18.4 2.5L14.2 2.5L10.5 11.2H18.2L14.2 16.2L22.2 11.2H14.5L18.4 2.5Z"
      fill="#3395FF"
    />
    <text
      x="27"
      y="18.5"
      fill="#0C2340"
      fontFamily="system-ui, -apple-system, sans-serif"
      fontSize="13"
      fontWeight="700"
      letterSpacing="-0.3px"
    >
      Razorpay
    </text>
  </svg>
);

// Official Visa & Mastercard Multi-card Badge
export const CardsBadge: React.FC<{ className?: string }> = ({ className = 'h-4' }) => (
  <svg
    viewBox="0 0 68 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Visa and Mastercard"
  >
    {/* Mastercard circles */}
    <circle cx="12" cy="12" r="8" fill="#EB001B" />
    <circle cx="21" cy="12" r="8" fill="#F79E1B" fillOpacity="0.88" />
    
    {/* Visa badge */}
    <rect x="36" y="4" width="30" height="16" rx="3" fill="#1434CB" />
    <text
      x="40"
      y="16"
      fill="#FFFFFF"
      fontFamily="sans-serif"
      fontSize="10"
      fontStyle="italic"
      fontWeight="900"
      letterSpacing="0.5px"
    >
      VISA
    </text>
  </svg>
);

// Google Pay / PhonePe pill
export const GPayBadge: React.FC<{ className?: string }> = ({ className = 'h-3.5' }) => (
  <svg
    viewBox="0 0 38 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Google Pay"
  >
    <rect width="38" height="18" rx="4" fill="#FFFFFF" stroke="#E2E8F0" />
    <path
      d="M10.8 9.1c0-.2 0-.5-.1-.7H6v1.4h2.7c-.1.6-.5 1.1-.9 1.4v1.2h1.6c.9-.9 1.4-2.1 1.4-3.3z"
      fill="#4285F4"
    />
    <path
      d="M6 14c1.4 0 2.5-.5 3.3-1.3l-1.6-1.2c-.4.3-1 .5-1.7.5-1.3 0-2.4-.9-2.8-2.1H1.5v1.3C2.4 12.9 4.1 14 6 14z"
      fill="#34A853"
    />
    <path
      d="M3.2 9.9c-.1-.3-.2-.7-.2-1s.1-.7.2-1V6.6H1.5C.9 7.7.5 8.8.5 9.9s.4 2.2 1 3.3l1.7-1.3z"
      fill="#FBBC04"
    />
    <path
      d="M6 5.8c.8 0 1.5.3 2 .8l1.5-1.5C8.5 4.3 7.4 3.7 6 3.7c-1.9 0-3.6 1.1-4.5 2.9l1.7 1.3c.4-1.2 1.5-2.1 2.8-2.1z"
      fill="#EA4335"
    />
    <text
      x="13.5"
      y="12.5"
      fill="#5F6368"
      fontFamily="system-ui, sans-serif"
      fontSize="8.5"
      fontWeight="600"
    >
      Pay
    </text>
  </svg>
);
