export const MARKETING_EASE = [0.22, 1, 0.36, 1] as const;

export const MARKETING_DURATIONS = {
  micro: 0.16,
  hover: 0.18,
  page: 0.28,
  mobileMenu: 0.32,
  reveal: 0.4,
  stagger: 0.055,
} as const;

export const MARKETING_VIEWPORT = {
  once: true,
  amount: 0.12,
} as const;

export function getPageTransition(reduced: boolean | null) {
  if (reduced) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.01 } },
      exit: { opacity: 0, transition: { duration: 0.01 } },
    };
  }
  return {
    initial: { opacity: 0 },
    animate: {
      opacity: 1,
      transition: { duration: MARKETING_DURATIONS.page, ease: MARKETING_EASE },
    },
    exit: {
      opacity: 0,
      transition: { duration: MARKETING_DURATIONS.micro, ease: MARKETING_EASE },
    },
  };
}
