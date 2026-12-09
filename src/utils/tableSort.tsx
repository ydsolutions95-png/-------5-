import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface TableSortState<K extends string = string> {
  key: K | null;
  direction: SortDirection;
}

export function toggleSortState<K extends string>(
  prev: TableSortState<K>,
  key: K
): TableSortState<K> {
  if (prev.key !== key) {
    return { key, direction: 'asc' };
  }
  if (prev.direction === 'asc') {
    return { key, direction: 'desc' };
  }
  return { key: null, direction: 'asc' };
}

export function compareSortValues(a: unknown, b: unknown, dir: SortDirection): number {
  const factor = dir === 'asc' ? 1 : -1;
  if (a === b) return 0;
  if (a === null || a === undefined) return 1 * factor;
  if (b === null || b === undefined) return -1 * factor;
  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * factor;
  }
  const sa = String(a);
  const sb = String(b);
  // Numeric-aware comparison if both start with digits/ISO dates
  if (/^\d{4}-\d{2}-\d{2}/.test(sa) && /^\d{4}-\d{2}-\d{2}/.test(sb)) {
    return sa.localeCompare(sb) * factor;
  }
  return sa.localeCompare(sb, 'ar', { numeric: true }) * factor;
}

export function sortTableRows<T, K extends string>(
  rows: T[],
  sort: TableSortState<K>,
  accessors: Record<K, (row: T) => string | number | null | undefined>
): T[] {
  if (!sort.key) return rows;
  const getter = accessors[sort.key];
  if (!getter) return rows;
  return [...rows].sort((a, b) => compareSortValues(getter(a), getter(b), sort.direction));
}

export function useTableSort<K extends string>(initialKey: K | null = null, initialDir: SortDirection = 'asc') {
  const [sort, setSort] = useState<TableSortState<K>>({ key: initialKey, direction: initialDir });
  const onSort = (key: K) => setSort((prev) => toggleSortState(prev, key));
  return { sort, setSort, onSort };
}

interface SortableThProps<K extends string> {
  sortKey: K;
  sort: TableSortState<K>;
  onSort: (key: K) => void;
  children: React.ReactNode;
  align?: 'right' | 'left' | 'center';
  className?: string;
}

export function SortableTh<K extends string>({
  sortKey,
  sort,
  onSort,
  children,
  align = 'right',
  className = '',
}: SortableThProps<K>) {
  const isActive = sort.key === sortKey;
  const justifyClass =
    align === 'center' ? 'justify-center' : align === 'left' ? 'justify-end' : 'justify-start';
  const textAlignClass =
    align === 'center' ? 'text-center' : align === 'left' ? 'text-left' : 'text-right';

  return (
    <th
      className={`${textAlignClass} select-none ${className}`}
      aria-sort={isActive ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 w-full ${justifyClass} cursor-pointer hover:opacity-85 transition-opacity font-inherit`}
      >
        <span>{children}</span>
        {isActive ? (
          sort.direction === 'asc' ? (
            <ArrowUp className="w-3 h-3 shrink-0" />
          ) : (
            <ArrowDown className="w-3 h-3 shrink-0" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" />
        )}
      </button>
    </th>
  );
}
