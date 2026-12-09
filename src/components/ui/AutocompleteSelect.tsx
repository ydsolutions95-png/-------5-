import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface AutocompleteOption {
  value: string;
  label: string;
  sublabel?: string;
  keywords?: string;
  disabled?: boolean;
}

interface AutocompleteSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AutocompleteOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowClear?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  buttonClassName?: string;
  ariaLabel?: string;
  title?: string;
  minDropdownWidth?: number;
}

export const AutocompleteSelect: React.FC<AutocompleteSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'اختر...',
  searchPlaceholder = 'ابحث هنا...',
  emptyText = 'لا توجد نتائج مطابقة',
  disabled = false,
  allowClear = false,
  size = 'md',
  className = '',
  buttonClassName = '',
  ariaLabel,
  title,
  minDropdownWidth = 220,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUpward: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.sublabel || ''} ${opt.keywords || ''} ${opt.value}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.max(rect.width, minDropdownWidth);
    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(280, openUpward ? spaceAbove - 8 : spaceBelow - 8));

    let left = rect.right - width; // RTL align right edge
    if (left < 8) left = 8;
    if (left + width > viewportW - 8) left = Math.max(8, viewportW - width - 8);

    const top = openUpward ? rect.top - 4 : rect.bottom + 4;
    setCoords({ top, left, width, maxHeight, openUpward });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const selectedFilteredIdx = filteredOptions.findIndex((o) => o.value === value);
    setHighlightedIdx(selectedFilteredIdx >= 0 ? selectedFilteredIdx : 0);
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handleScrollOrResize = () => updatePosition();
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query]);

  const handleSelect = (opt: AutocompleteOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!disabled) setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setHighlightedIdx((prev) => (prev + 1) % filteredOptions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setHighlightedIdx((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIdx];
      if (target && !target.disabled) {
        handleSelect(target);
      }
    }
  };

  const sizeClasses =
    size === 'xs'
      ? 'h-7 px-2 text-xs rounded'
      : size === 'sm'
      ? 'h-8 px-2.5 text-xs rounded-md'
      : 'h-9 px-3 text-sm rounded-lg';

  return (
    <div className={`relative inline-flex w-full ${className}`} dir="rtl">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        data-erp-control="true"
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-1.5 border text-right transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-brand)] disabled:opacity-55 disabled:cursor-not-allowed ${sizeClasses} ${buttonClassName}`}
        style={{
          backgroundColor: 'var(--erp-input-bg)',
          borderColor: open ? 'var(--erp-brand)' : 'var(--erp-border-strong)',
          color: 'var(--erp-control-text)',
        }}
      >
        <span className="truncate flex-1 text-right">
          {selectedOption ? (
            selectedOption.label
          ) : (
            <span style={{ color: 'var(--erp-text-soft)' }}>{placeholder}</span>
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {allowClear && selectedOption && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="مسح الاختيار"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
              style={{ color: 'var(--erp-text-soft)' }}
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            style={{ color: 'var(--erp-text-soft)' }}
          />
        </span>
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            id={listId}
            role="listbox"
            dir="rtl"
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUpward ? 'translateY(-100%)' : 'none',
              zIndex: 9999,
              backgroundColor: 'var(--erp-surface)',
              borderColor: 'var(--erp-border-strong)',
              color: 'var(--erp-text)',
            }}
            className="rounded-lg border shadow-xl overflow-hidden flex flex-col"
          >
            <div
              className="p-1.5 border-b flex items-center gap-1.5"
              style={{
                borderColor: 'var(--erp-border)',
                backgroundColor: 'var(--erp-surface-2)',
              }}
            >
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--erp-text-soft)' }} />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs outline-none placeholder:opacity-70"
                style={{ color: 'var(--erp-text)' }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  style={{ color: 'var(--erp-text-soft)' }}
                  aria-label="مسح البحث"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div
              className="overflow-y-auto py-1"
              style={{ maxHeight: coords.maxHeight }}
            >
              {filteredOptions.length === 0 ? (
                <div
                  className="px-3 py-4 text-center text-xs"
                  style={{ color: 'var(--erp-text-soft)' }}
                >
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIdx;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`w-full text-right px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 transition-colors ${
                        opt.disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--erp-brand-soft)'
                          : isHighlighted
                          ? 'var(--erp-row-hover)'
                          : 'transparent',
                        color: isSelected ? 'var(--erp-brand-text)' : 'var(--erp-text)',
                      }}
                    >
                      <div className="min-w-0 flex-1 text-right">
                        <div className="truncate font-medium">{opt.label}</div>
                        {opt.sublabel && (
                          <div
                            className="truncate text-[11px] opacity-80"
                            style={{ color: 'var(--erp-text-soft)' }}
                          >
                            {opt.sublabel}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--erp-accent)' }}
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
