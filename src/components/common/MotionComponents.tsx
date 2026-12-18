import React from 'react';
import { motion, HTMLMotionProps } from 'motion/react';
import {
  buttonPressProps,
  cardHoverProps,
  pageTransitionVariants,
  chipPressProps,
  prefersReducedMotion,
} from './motionTokens';

/**
 * 1. AnimatedPage - Smooth Route Entrance
 */
export interface AnimatedPageProps extends HTMLMotionProps<'div'> {
  children: React.ReactNode;
  className?: string;
}

export const AnimatedPage: React.FC<AnimatedPageProps> = ({
  children,
  className = '',
  ...props
}) => {
  const reduced = prefersReducedMotion();
  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : pageTransitionVariants.initial}
      animate={reduced ? { opacity: 1 } : pageTransitionVariants.animate}
      exit={reduced ? { opacity: 0 } : pageTransitionVariants.exit}
      className={`w-full ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
};

/**
 * 2. AnimatedButton - Interactive Feedback (Hover elevation + Tap compression)
 */
export interface AnimatedButtonProps extends HTMLMotionProps<'button'> {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'icon';
  isLoading?: boolean;
}

export const AnimatedButton: React.FC<AnimatedButtonProps> = ({
  children,
  className = '',
  disabled,
  isLoading,
  ...props
}) => {
  const isInteractive = !disabled && !isLoading;
  const reduced = prefersReducedMotion();

  return (
    <motion.button
      whileHover={isInteractive && !reduced ? buttonPressProps.whileHover : undefined}
      whileTap={isInteractive && !reduced ? buttonPressProps.whileTap : undefined}
      aria-busy={isLoading || undefined}
      disabled={disabled || isLoading}
      className={`transition-colors relative overflow-hidden select-none inline-flex items-center justify-center ${className} ${
        isLoading ? 'cursor-wait' : disabled ? 'disabled:control-muted' : 'cursor-pointer active:brightness-95'
      }`}
      {...props}
    >
      {children}
    </motion.button>
  );
};

/**
 * 3. AnimatedCard - Subtle Elevation & Border Highlights
 */
export interface AnimatedCardProps extends HTMLMotionProps<'div'> {
  children: React.ReactNode;
  hoverable?: boolean;
}

export const AnimatedCard: React.FC<AnimatedCardProps> = ({
  children,
  className = '',
  hoverable = true,
  ...props
}) => {
  const reduced = prefersReducedMotion();
  return (
    <motion.div
      whileHover={hoverable && !reduced ? cardHoverProps.whileHover : undefined}
      whileTap={hoverable && !reduced ? cardHoverProps.whileTap : undefined}
      className={`transition-shadow transition-colors duration-200 ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
};

/**
 * 4. AnimatedChip - Micro-interaction for tags, filters, modifier pills
 */
export interface AnimatedChipProps extends HTMLMotionProps<'button'> {
  children: React.ReactNode;
  selected?: boolean;
}

export const AnimatedChip: React.FC<AnimatedChipProps> = ({
  children,
  className = '',
  selected,
  ...props
}) => {
  const reduced = prefersReducedMotion();
  return (
    <motion.button
      whileHover={!reduced ? chipPressProps.whileHover : undefined}
      whileTap={!reduced ? chipPressProps.whileTap : undefined}
      className={`transition-all duration-150 select-none cursor-pointer ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
};

/**
 * 5. AnimatedNumber - Badge & Cart counter pulse
 */
export const AnimatedCounter: React.FC<{ value: number | string; className?: string }> = ({
  value,
  className = '',
}) => {
  return (
    <motion.span
      key={value}
      initial={{ scale: 0.82, opacity: 0.6 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={`inline-block tabular-nums ${className}`}
    >
      {value}
    </motion.span>
  );
};
