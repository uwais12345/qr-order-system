import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, MessageSquare, Minus, Plus, Sparkles, Star, X } from 'lucide-react';
import {
  calculateCartItemUnitPrice,
  formatCurrency,
  hasConfiguredCustomizations,
  validateCustomizationSelections,
} from '../../domain/serveqrLogic';
import type { CartItem, MenuItem, SelectedCustomization } from '../../domain/types';
import { FoodImage } from '../../components/FoodImage';
import { VegIndicator } from '../../components/StatusText';
import { AnimatedButton, AnimatedChip, AnimatedCounter } from '../../components/common/MotionComponents';
import { bottomSheetVariants, modalBackdropVariants } from '../../components/common/motionTokens';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface FoodCustomizationSheetProps {
  item: MenuItem;
  currencySymbol: string;
  initialCartItem?: CartItem | null;
  onClose: () => void;
  onConfirm: (payload: {
    selectedCustomizations: SelectedCustomization[];
    specialInstructions: string;
    quantity: number;
  }) => void;
}

const QUICK_TAGS = [
  'Less spicy',
  'No spring onions',
  'Extra sauce on side',
  'Well done & crispy',
  'Less oil',
  'Pack cutlery',
];

export const FoodCustomizationSheet: React.FC<FoodCustomizationSheetProps> = ({
  item,
  currencySymbol,
  initialCartItem,
  onClose,
  onConfirm,
}) => {
  const configuredGroups = useMemo(
    () => item.customizations.filter((g) => g.choices.length > 0),
    [item.customizations]
  );
  const hasOptions = hasConfiguredCustomizations(item);

  const [selected, setSelected] = useState<SelectedCustomization[]>(
    () => initialCartItem?.selectedCustomizations ?? []
  );
  const [instructions, setInstructions] = useState(
    initialCartItem?.specialInstructions ?? ''
  );
  const [quantity, setQuantity] = useState(initialCartItem?.quantity ?? 1);
  const [missingGroupIds, setMissingGroupIds] = useState<string[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  useBodyScrollLock(true);

  // Close cleanly on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const unitPrice = calculateCartItemUnitPrice(item.price, selected);
  const totalPrice = unitPrice * quantity;

  const isChoiceSelected = (groupId: string, choiceId: string) =>
    selected.some((s) => s.groupId === groupId && s.choiceId === choiceId);

  const handleToggleChoice = (
    groupId: string,
    groupName: string,
    type: 'single' | 'multiple',
    choice: { id: string; label: string; priceDelta: number }
  ) => {
    setSelected((prev) => {
      const exists = prev.some((s) => s.groupId === groupId && s.choiceId === choice.id);
      let next: SelectedCustomization[];
      if (type === 'single') {
        const withoutGroup = prev.filter((s) => s.groupId !== groupId);
        next = [
          ...withoutGroup,
          {
            groupId,
            groupName,
            choiceId: choice.id,
            choiceLabel: choice.label,
            priceDelta: choice.priceDelta,
          },
        ];
      } else if (exists) {
        next = prev.filter((s) => !(s.groupId === groupId && s.choiceId === choice.id));
      } else {
        next = [
          ...prev,
          {
            groupId,
            groupName,
            choiceId: choice.id,
            choiceLabel: choice.label,
            priceDelta: choice.priceDelta,
          },
        ];
      }

      const validation = validateCustomizationSelections(configuredGroups, next);
      setMissingGroupIds(validation.missingGroupIds);
      if (validation.valid) {
        setValidationError(null);
      }
      return next;
    });
  };

  const handleToggleQuickTag = (tag: string) => {
    setInstructions((prev) => {
      const trimmed = prev.trim();
      const tagLower = tag.toLowerCase();
      // If already present, don't duplicate
      if (trimmed.toLowerCase().includes(tagLower)) {
        return prev;
      }
      return trimmed ? `${trimmed}, ${tag}` : tag;
    });
  };

  const handleConfirm = () => {
    const validation = validateCustomizationSelections(configuredGroups, selected);
    if (!validation.valid) {
      setMissingGroupIds(validation.missingGroupIds);
      setValidationError(
        `Please select ${validation.missingGroupNames.join(', ')} to continue.`
      );
      return;
    }

    onConfirm({
      selectedCustomizations: selected,
      specialInstructions: instructions.trim(),
      quantity,
    });
  };

  return (
    <AnimatePresence>
      <motion.div
        variants={modalBackdropVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 overscroll-contain touch-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-dish-title"
      >
        <motion.div
          variants={bottomSheetVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className="w-full sm:max-w-lg bg-white rounded-t-[28px] sm:rounded-[24px] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col border border-slate-200/80 touch-auto overscroll-contain"
        >
          {/* Top grab handle */}
          <div className="pt-3 pb-1 flex justify-center shrink-0">
            <span className="w-12 h-1.5 rounded-full bg-slate-200" aria-hidden="true" />
          </div>

          {/* Top Header Card */}
          <div className="px-5 pt-1 pb-4 relative shrink-0 bg-white">
            {/* Close Button top right */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute right-5 top-1 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Tags row: Veg icon, Chef's Special, Rating */}
            <div className="flex items-center gap-2 pr-10 flex-wrap">
              <VegIndicator isVeg={item.isVeg} />
              
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                Chef's Special
              </span>

              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                4.9
              </span>
            </div>

            {/* Main title, price, description + Image */}
            <div className="mt-2.5 flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <h2
                  id="custom-dish-title"
                  className="font-display font-bold text-slate-900 text-[19px] sm:text-[21px] leading-tight tracking-tight text-balance"
                >
                  {item.name}
                </h2>

                <p className="font-mono text-base font-bold text-[#087F5B] mt-1 tabular-nums">
                  {formatCurrency(unitPrice, currencySymbol)}
                </p>

                {item.description && (
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed max-w-sm line-clamp-3">
                    {item.description}
                  </p>
                )}
              </div>

              {/* Rounded Preview Thumbnail */}
              <div className="w-[88px] h-[88px] sm:w-[94px] sm:h-[94px] rounded-2xl overflow-hidden bg-slate-50 shadow-sm border border-slate-200/80 shrink-0">
                <FoodImage sizes="126px"
                  src={item.imageUrl}
                  alt={item.name}
                  priority
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          <div className="h-px bg-slate-100 mx-5 shrink-0" />

          {/* Scrollable Body */}
          <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1 overscroll-contain bg-white">
            {/* Customization Groups if present */}
            {hasOptions && (
              <div className="space-y-3.5">
                {configuredGroups.map((group) => {
                  const isMissing = missingGroupIds.includes(group.id);
                  return (
                    <fieldset
                      key={group.id}
                      className={`rounded-2xl border p-3.5 transition-colors shadow-xs ${
                        isMissing
                          ? 'border-rose-300 bg-rose-50/40'
                          : 'border-slate-200/90 bg-white'
                      }`}
                    >
                      <legend className="sr-only">{group.name}</legend>
                      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
                        <div>
                          <p className="font-bold text-sm text-slate-900 leading-tight">
                            {group.name}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {group.required ? 'Required' : 'Optional'} ·{' '}
                            {group.type === 'single' ? 'Select 1' : 'Select multiple'}
                          </p>
                        </div>
                        {group.required && (
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                              isMissing
                                ? 'bg-rose-100 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            Required
                          </span>
                        )}
                      </div>

                      <div className="divide-y divide-slate-100">
                        {group.choices.map((choice) => {
                          const checked = isChoiceSelected(group.id, choice.id);
                          return (
                            <label
                              key={choice.id}
                              className="py-2.5 flex items-center justify-between gap-3 cursor-pointer select-none"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type={group.type === 'single' ? 'radio' : 'checkbox'}
                                  name={group.id}
                                  checked={checked}
                                  onChange={() =>
                                    handleToggleChoice(group.id, group.name, group.type, choice)
                                  }
                                  className="sr-only"
                                />
                                {group.type === 'single' ? (
                                  <span
                                    aria-hidden="true"
                                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                                      checked
                                        ? 'border-[#087F5B] bg-[#087F5B]'
                                        : 'border-slate-300 bg-white'
                                    }`}
                                  >
                                    {checked && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                                    )}
                                  </span>
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                      checked
                                        ? 'border-[#087F5B] bg-[#087F5B] text-white'
                                        : 'border-slate-300 bg-white'
                                    }`}
                                  >
                                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                                  </span>
                                )}
                                <span
                                  className={`text-xs ${
                                    checked
                                      ? 'font-semibold text-slate-900'
                                      : 'font-normal text-slate-700'
                                  }`}
                                >
                                  {choice.label}
                                </span>
                              </span>

                              <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                                {choice.priceDelta > 0
                                  ? `+${formatCurrency(choice.priceDelta, currencySymbol)}`
                                  : 'Included'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            )}

            {/* Special Cooking Notes Section Matching Design */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <MessageSquare className="w-4 h-4 text-[#087F5B]" />
                <span>Special Cooking Notes</span>
              </div>

              {/* Quick Pills / Tags */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {QUICK_TAGS.map((tag) => {
                  const active = instructions.toLowerCase().includes(tag.toLowerCase());
                  return (
                    <AnimatedChip
                      key={tag}
                      type="button"
                      onClick={() => handleToggleQuickTag(tag)}
                      className={`text-[11px] font-medium px-2.5 py-1 rounded-full transition-colors cursor-pointer border ${
                        active
                          ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                          : 'bg-emerald-50/70 hover:bg-emerald-100/70 text-[#087F5B] border-emerald-200/60'
                      }`}
                    >
                      + {tag}
                    </AnimatedChip>
                  );
                })}
              </div>

              {/* Textarea */}
              <div className="mt-1">
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="e.g. Allergies, less salt, extra crispy, sauce separately..."
                  className="w-full px-3.5 py-2.5 text-xs bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 focus:border-[#087F5B] rounded-2xl focus:outline-none transition-colors placeholder:text-slate-400 resize-none text-slate-800"
                />
              </div>
            </div>
          </div>

          {validationError && (
            <div
              role="alert"
              className="mx-5 mb-2 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700 shrink-0"
            >
              {validationError}
            </div>
          )}

          {/* Bottom Fixed Action Bar */}
          <div className="px-5 py-3.5 bg-white border-t border-slate-200/80 flex items-center gap-3 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            {/* Quantity Stepper (Pill style matching user design) */}
            <div
              className="inline-flex items-center bg-slate-50 rounded-2xl p-1 gap-2 shrink-0 border border-slate-200"
              role="group"
              aria-label="Item quantity"
            >
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="w-8 h-8 rounded-xl bg-white border border-slate-200/70 shadow-xs flex items-center justify-center text-slate-700 hover:text-[#087F5B] hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              <span
                className="w-5 text-center font-bold text-xs text-slate-900 tabular-nums"
                aria-live="polite"
              >
                {quantity}
              </span>

              <button
                type="button"
                onClick={() => setQuantity((q) => q + 1)}
                aria-label="Increase quantity"
                className="w-8 h-8 rounded-xl bg-white border border-slate-200/70 shadow-xs flex items-center justify-center text-slate-700 hover:text-[#087F5B] hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Green Add Item to Order Pill Button */}
            <AnimatedButton
              type="button"
              onClick={handleConfirm}
              className="flex-1 min-h-[46px] px-5 bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.99] text-white rounded-2xl flex items-center justify-between transition-all cursor-pointer shadow-sm shadow-[#087F5B]/20"
            >
              <span className="font-bold text-xs sm:text-sm">
                {initialCartItem ? 'Update Order Item' : 'Add Item to Order'}
              </span>
              <span className="font-mono font-bold text-xs sm:text-sm text-emerald-100 tabular-nums">
                {formatCurrency(totalPrice, currencySymbol)}
              </span>
            </AnimatedButton>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

