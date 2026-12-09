import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Sparkles, X } from 'lucide-react';

interface AutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  inputClassName?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  ariaLabel?: string;
}

export const AutocompleteInput: React.FC<AutocompleteInputProps> = ({
  value,
  onChange,
  suggestions,
  placeholder = '',
  disabled = false,
  readOnly = false,
  size = 'sm',
  className = '',
  inputClassName = '',
  inputRef,
  onKeyDown,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  } | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const assignRef = (el: HTMLInputElement | null) => {
    internalInputRef.current = el;
    if (typeof inputRef === 'function') {
      inputRef(el);
    } else if (inputRef && 'current' in inputRef) {
      (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
    }
  };

  const filteredSuggestions = useMemo(() => {
    const q = value.trim().toLowerCase();
    const unique = Array.from(new Set(suggestions.map((s) => s.trim()).filter(Boolean)));
    if (!q) return unique.slice(0, 15);
    return unique.filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q).slice(0, 15);
  }, [suggestions, value]);

  const updatePosition = () => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.max(rect.width, 220);
    const spaceBelow = viewportH - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    let left = rect.right - width;
    if (left < 8) left = 8;
    if (left + width > viewportW - 8) left = Math.max(8, viewportW - width - 8);
    const top = openUpward ? rect.top - 4 : rect.bottom + 4;
    setCoords({ top, left, width, openUpward });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapperRef.current?.contains(target) || dropdownRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [open]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (open && filteredSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % filteredSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev <= 0 ? filteredSuggestions.length - 1 : prev - 1));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        setHighlightedIdx(-1);
        return;
      }
      if (e.key === 'Enter' && highlightedIdx >= 0 && filteredSuggestions[highlightedIdx]) {
        e.preventDefault();
        onChange(filteredSuggestions[highlightedIdx]);
        setOpen(false);
        setHighlightedIdx(-1);
        return;
      }
    }
    if (e.key === 'ArrowDown' && !open && filteredSuggestions.length > 0) {
      e.preventDefault();
      setOpen(true);
      setHighlightedIdx(0);
      return;
    }
    onKeyDown?.(e);
  };

  const sizeClass =
    size === 'xs' ? 'py-1 px-2 text-xs' : size === 'sm' ? 'py-1.5 px-2.5 text-xs' : 'py-2 px-3 text-sm';

  return (
    <div ref={wrapperRef} className={`relative flex items-center w-full ${className}`} dir="rtl">
      <input
        ref={assignRef}
        type="text"
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={ariaLabel || placeholder}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        data-erp-control="true"
        data-autocomplete-open={open ? 'true' : 'false'}
        onFocus={() => {
          if (!disabled && !readOnly) {
            setOpen(true);
            setHighlightedIdx(-1);
          }
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (!open && !disabled && !readOnly) setOpen(true);
          setHighlightedIdx(-1);
        }}
        onKeyDown={handleInputKeyDown}
        placeholder={placeholder}
        className={`w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] pl-11 focus:outline-none focus:border-[var(--erp-brand-border)] ${sizeClass} ${inputClassName}`}
        style={{ color: 'var(--erp-control-text)' }}
      />
      <div className="absolute left-1.5 flex items-center gap-0.5">
        {value && !disabled && !readOnly && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              onChange('');
              internalInputRef.current?.focus();
            }}
            aria-label="مسح النص"
            className="p-0.5 text-[var(--erp-text-soft)] hover:text-[var(--erp-text)] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
        {!disabled && !readOnly && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              setOpen((p) => !p);
              internalInputRef.current?.focus();
            }}
            aria-label="عرض الاقتراحات"
            className="p-0.5 text-[var(--erp-text-soft)] hover:text-[var(--erp-brand-text)] cursor-pointer"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {open &&
        coords &&
        filteredSuggestions.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            id={listId}
            role="listbox"
            dir="rtl"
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
            className="rounded-md border shadow-xl max-h-56 overflow-y-auto py-1"
          >
            <div className="px-2.5 py-1 text-[10px] font-bold text-[var(--erp-text-soft)] border-b border-[var(--erp-border)] flex items-center gap-1 bg-[var(--erp-surface-2)]">
              <Sparkles className="w-3 h-3 text-[var(--erp-accent)]" />
              <span>اقتراحات البيان (اختر أو واصل الكتابة)</span>
            </div>
            {filteredSuggestions.map((item, idx) => (
              <button
                key={`${item}-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === highlightedIdx}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(item);
                  setOpen(false);
                  setHighlightedIdx(-1);
                }}
                onMouseEnter={() => setHighlightedIdx(idx)}
                className="w-full text-right px-2.5 py-1.5 text-xs transition-colors cursor-pointer block truncate"
                style={{
                  backgroundColor: idx === highlightedIdx ? 'var(--erp-brand-soft)' : 'transparent',
                  color: idx === highlightedIdx ? 'var(--erp-brand-text)' : 'var(--erp-control-text)',
                }}
              >
                {item}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};
