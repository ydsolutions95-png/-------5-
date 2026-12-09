import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface MultiSelectFilterProps {
  label: string;
  selectedValues: string[];
  onChange: (nextValues: string[]) => void;
  options: MultiSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
}

export const MultiSelectFilter: React.FC<MultiSelectFilterProps> = ({
  label,
  selectedValues,
  onChange,
  options,
  placeholder = 'الكل',
  searchPlaceholder = 'بحث في القائمة...',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.sublabel || ''} ${o.value}`.toLowerCase().includes(q)
    );
  }, [options, query]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.max(rect.width, 240);
    let left = rect.right - width;
    if (left < 8) left = 8;
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    setCoords({ top: rect.bottom + 4, left, width });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleResize = () => updatePosition();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || dropdownRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleResize, true);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleResize, true);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [open]);

  const toggleValue = (val: string) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  const selectAll = () => {
    onChange(options.map((o) => o.value));
  };

  const clearAll = () => {
    onChange([]);
  };

  const summaryText = useMemo(() => {
    if (selectedValues.length === 0) return placeholder;
    if (selectedValues.length === 1) {
      return options.find((o) => o.value === selectedValues[0])?.label ?? selectedValues[0];
    }
    return `${selectedValues.length} محدد`;
  }, [selectedValues, options, placeholder]);

  return (
    <div className={`relative inline-flex flex-col gap-1 ${className}`} dir="rtl">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="h-9 px-3 rounded-lg border flex items-center justify-between gap-2 text-xs font-medium transition-colors"
        style={{
          backgroundColor: 'var(--erp-input-bg)',
          borderColor: selectedValues.length > 0 ? 'var(--erp-brand)' : 'var(--erp-border-strong)',
          color: 'var(--erp-text)',
        }}
      >
        <span className="truncate">
          <span style={{ color: 'var(--erp-text-soft)' }}>{label}: </span>
          <span className="font-semibold tabular-nums">{summaryText}</span>
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {selectedValues.length > 0 && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="إلغاء التصفية"
              onClick={(e) => {
                e.stopPropagation();
                clearAll();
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
            dir="rtl"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
              backgroundColor: 'var(--erp-surface)',
              borderColor: 'var(--erp-border-strong)',
              color: 'var(--erp-text)',
            }}
            className="rounded-lg border shadow-xl overflow-hidden flex flex-col"
          >
            <div
              className="p-2 border-b flex items-center gap-1.5"
              style={{
                borderColor: 'var(--erp-border)',
                backgroundColor: 'var(--erp-surface-2)',
              }}
            >
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--erp-text-soft)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: 'var(--erp-text)' }}
              />
            </div>

            <div
              className="px-2.5 py-1.5 border-b flex items-center justify-between text-[11px]"
              style={{ borderColor: 'var(--erp-border)' }}
            >
              <button
                type="button"
                onClick={selectAll}
                className="font-semibold hover:underline"
                style={{ color: 'var(--erp-brand-text)' }}
              >
                تحديد الكل ({options.length})
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="hover:underline"
                style={{ color: 'var(--erp-text-soft)' }}
              >
                مسح التحديد
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs" style={{ color: 'var(--erp-text-soft)' }}>
                  لا توجد خيارات مطابقة
                </div>
              ) : (
                filtered.map((opt) => {
                  const checked = selectedValues.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleValue(opt.value)}
                      className="w-full text-right px-2.5 py-1.5 text-xs flex items-center gap-2 transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                      style={{
                        backgroundColor: checked ? 'var(--erp-brand-soft)' : 'transparent',
                        color: checked ? 'var(--erp-brand-text)' : 'var(--erp-text)',
                      }}
                    >
                      <span
                        className="w-4 h-4 rounded border flex items-center justify-center shrink-0"
                        style={{
                          borderColor: checked ? 'var(--erp-brand)' : 'var(--erp-border-strong)',
                          backgroundColor: checked ? 'var(--erp-brand)' : 'transparent',
                          color: '#fff',
                        }}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      <span className="flex-1 truncate font-medium">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="text-[11px] shrink-0" style={{ color: 'var(--erp-text-soft)' }}>
                          {opt.sublabel}
                        </span>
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
