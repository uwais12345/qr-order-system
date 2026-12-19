/**
 * SERVEQR GLOBAL MOTION DESIGN SYSTEM TOKENS & UTILITIES
 * ======================================================
 * Built with motion/react & CSS variables.
 * Enforces smooth, consistent, accessible 60fps micro-interactions.
 */

// 1. DURATION TOKENS (seconds for motion/react, ms for CSS)
export const MOTION_DURATIONS = {
  instant: 0.1,      // 100ms - button press
  fast: 0.15,        // 150ms - hover, tooltips, icons
  normal: 0.22,      // 220ms - dropdowns, popovers, badges
  medium: 0.28,      // 280ms - modals, sheet drawers, cards
  page: 0.25,        // 250ms - route cross-fades
  deliberate: 0.35,  // 350ms - full screen panels, KDS columns
} as const;

// 2. EASING CURVES (refined cubic-beziers - no erratic bounces)
export const MOTION_EASINGS = {
  // Premium iOS / macOS native ease-out
  easeOutQuart: [0.22, 1, 0.36, 1] as [number, number, number, number],
  // Snappy enter
  easeOutExpo: [0.16, 1, 0.3, 1] as [number, number, number, number],
  // Natural exit
  easeInQuad: [0.4, 0, 1, 1] as [number, number, number, number],
  // Smooth symmetric
  easeInOutCubic: [0.65, 0, 0.35, 1] as [number, number, number, number],
  // Subtle spring (for interactive buttons & chips)
  springSubtle: { type: 'spring' as const, stiffness: 420, damping: 30 },
  springSheet: { type: 'spring' as const, stiffness: 350, damping: 32 },
} as const;

// 3. REUSABLE ANIMATION VARIANTS FOR FRAMER MOTION / MOTION

// Customer mobile-first iOS slide-fade transition (Menu <-> Cart <-> Tracking)
export const customerPageTransitionVariants = {
  initial: { opacity: 0, y: 12 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.22,
      ease: [0.16, 1, 0.3, 1] as [number, number, number, number],
    },
  },
  exit: {
    opacity: 0,
    y: -8,
    transition: {
      duration: 0.14,
      ease: [0.4, 0, 1, 1] as [number, number, number, number],
    },
  },
};

// Admin & KDS fast, responsive pure fade transition (Zero lag feeling)
export const adminPageTransitionVariants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: {
      duration: 0.15,
      ease: [0.22, 1, 0.36, 1] as [number, number, number, number],
    },
  },
  exit: {
    opacity: 0,
    transition: {
      duration: 0.1,
      ease: [0.4, 0, 1, 1] as [number, number, number, number],
    },
  },
};

export const pageTransitionVariants = customerPageTransitionVariants;

export const modalBackdropVariants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: MOTION_DURATIONS.fast, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] },
  },
  exit: {
    opacity: 0,
    transition: { duration: MOTION_DURATIONS.fast, ease: [0.4, 0, 1, 1] as [number, number, number, number] },
  },
};

export const modalPanelVariants = {
  initial: { opacity: 0, scale: 0.96, y: 12 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      duration: MOTION_DURATIONS.medium,
      ease: MOTION_EASINGS.easeOutExpo,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: 8,
    transition: {
      duration: MOTION_DURATIONS.fast,
      ease: MOTION_EASINGS.easeInQuad,
    },
  },
};

export const bottomSheetVariants = {
  initial: { y: '100%', opacity: 0.4 },
  animate: {
    y: 0,
    opacity: 1,
    transition: MOTION_EASINGS.springSheet,
  },
  exit: {
    y: '100%',
    opacity: 0,
    transition: {
      duration: MOTION_DURATIONS.fast,
      ease: MOTION_EASINGS.easeInQuad,
    },
  },
};

export const dropdownVariants = {
  initial: { opacity: 0, scale: 0.95, y: -4 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      duration: MOTION_DURATIONS.fast,
      ease: MOTION_EASINGS.easeOutExpo,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -4,
    transition: {
      duration: MOTION_DURATIONS.instant,
      ease: MOTION_EASINGS.easeInQuad,
    },
  },
};

export const toastVariants = {
  initial: { opacity: 0, y: 16, scale: 0.92 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: MOTION_DURATIONS.normal,
      ease: MOTION_EASINGS.easeOutExpo,
    },
  },
  exit: {
    opacity: 0,
    y: 10,
    scale: 0.95,
    transition: {
      duration: MOTION_DURATIONS.fast,
      ease: MOTION_EASINGS.easeInQuad,
    },
  },
};

export const cardHoverProps = {
  whileHover: { y: -1, transition: { duration: MOTION_DURATIONS.fast, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] } },
  whileTap: { scale: 0.99, transition: { duration: MOTION_DURATIONS.instant } },
};

export const buttonPressProps = {
  whileHover: { y: -1, transition: { duration: MOTION_DURATIONS.fast } },
  whileTap: { scale: 0.97, transition: { duration: MOTION_DURATIONS.instant } },
};

export const chipPressProps = {
  whileHover: { y: -1, transition: { duration: MOTION_DURATIONS.fast } },
  whileTap: { scale: 0.95 },
  transition: { duration: MOTION_DURATIONS.fast, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] },
};

// 4. ACCESSIBILITY HELPER (prefers-reduced-motion check)
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
