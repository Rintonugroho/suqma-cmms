'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import {
  getStatusStyle,
  PRIORITY_META,
  type AppLocale,
  type PriorityCode,
  type StatusTone,
} from '@/lib/designSystem';

/* -------------------------------------------------------------------------- */
/* 1. StatusBadge & PriorityBadge                                             */
/* -------------------------------------------------------------------------- */

export interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  icon?: ReactNode;
  dot?: boolean;
  className?: string;
}

export function StatusBadge({
  label,
  tone = 'neutral',
  icon,
  dot = false,
  className = '',
}: StatusBadgeProps) {
  const st = getStatusStyle(tone);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-0.5 text-[11.5px] font-bold leading-4 tracking-tight ${st.badge} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${st.dot}`} aria-hidden="true" />}
      {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
      <span>{label}</span>
    </span>
  );
}

export function PriorityBadge({
  priority,
  lang = 'id',
  compact = false,
  className = '',
}: {
  priority: PriorityCode;
  lang?: AppLocale;
  compact?: boolean;
  className?: string;
}) {
  const meta = PRIORITY_META[priority];
  const label = compact ? meta.code : lang === 'en' ? meta.labelEn : meta.labelId;
  return <StatusBadge label={label} tone={meta.tone} dot className={className} />;
}

/* -------------------------------------------------------------------------- */
/* 2. AlertCard (Row 1 — Critical Attention)                                  */
/* -------------------------------------------------------------------------- */

export interface AlertCardProps {
  label: string;
  value: number | string;
  tone: StatusTone;
  icon: ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  className?: string;
}

export function AlertCard({
  label,
  value,
  tone,
  icon,
  onClick,
  ariaLabel,
  className = '',
}: AlertCardProps) {
  const st = getStatusStyle(tone);
  const interactive = Boolean(onClick);
  const Tag = interactive ? 'button' : 'div';

  return (
    <Tag
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      aria-label={ariaLabel || `${label}: ${value}`}
      className={`group flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-[background-color,border-color,box-shadow] duration-150 ${st.alertCard} ${
        interactive ? 'cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0369A1]' : ''
      } ${className}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${st.alertIcon}`} aria-hidden="true">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="suqma-kpi-num text-[26px] font-extrabold leading-none tracking-tight text-[#0F172A] sm:text-[28px]">
            {value}
          </p>
          <p className="mt-0.5 truncate text-[12.5px] font-semibold text-[#334155]">{label}</p>
        </div>
      </div>
      {interactive && (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-slate-600"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 5 5 5-5 5" />
        </svg>
      )}
    </Tag>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. KpiCard (Row 2 — Main Enterprise KPI)                                   */
/* -------------------------------------------------------------------------- */

export interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: ReactNode;
  valueTone?: StatusTone | 'default';
  onClick?: () => void;
  className?: string;
}

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  valueTone = 'default',
  onClick,
  className = '',
}: KpiCardProps) {
  const valueCls =
    valueTone === 'default' ? 'text-[#0F172A]' : getStatusStyle(valueTone).text;
  const interactive = Boolean(onClick);
  const Tag = interactive ? 'button' : 'div';

  return (
    <Tag
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      className={`flex w-full flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[background-color,border-color,box-shadow] duration-150 ${
        interactive
          ? 'cursor-pointer hover:border-sky-300 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0369A1]'
          : ''
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-bold tracking-tight text-[#0F172A]">{title}</span>
        {icon && (
          <span className="shrink-0 text-slate-400" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2">
        <p className={`suqma-kpi-num text-[28px] font-extrabold leading-tight tracking-tight sm:text-[32px] ${valueCls}`}>
          {value}
        </p>
        {subtitle && (
          <p className="mt-0.5 truncate text-[12px] font-medium text-[#475569]">{subtitle}</p>
        )}
      </div>
    </Tag>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. ActionButton                                                            */
/* -------------------------------------------------------------------------- */

export interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
}

export function ActionButton({
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ActionButtonProps) {
  const variantCls = {
    primary: 'border-transparent bg-[#0369A1] text-white hover:bg-[#075985] shadow-xs',
    secondary: 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-slate-50',
    danger: 'border-transparent bg-[#DC2626] text-white hover:bg-red-700 shadow-xs',
    ghost: 'border-transparent bg-transparent text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]',
  }[variant];

  const sizeCls = {
    sm: 'min-h-[34px] px-3 py-1.5 text-xs',
    md: 'min-h-[38px] sm:min-h-[36px] px-3.5 py-1.5 text-[13px]',
    lg: 'min-h-[48px] px-4 py-2.5 text-sm',
  }[size];

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-bold tracking-tight transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0369A1] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${variantCls} ${sizeCls} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...rest}
    >
      {loading ? (
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      ) : (
        icon && <span className="shrink-0" aria-hidden="true">{icon}</span>
      )}
      <span>{children}</span>
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. SearchFilterBar                                                         */
/* -------------------------------------------------------------------------- */

export interface SearchFilterBarProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function SearchFilterBar({
  value,
  onChange,
  placeholder = 'Cari...',
  filters,
  actions,
  className = '',
}: SearchFilterBarProps) {
  return (
    <div
      className={`flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ${className}`}
    >
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          >
            <circle cx="9" cy="9" r="5.5" />
            <path strokeLinecap="round" d="m13.5 13.5 3.5 3.5" />
          </svg>
          <input
            type="search"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white pl-9 pr-8 text-base text-[#0F172A] placeholder:text-slate-400 focus:border-[#0369A1] focus:outline-none focus:ring-2 focus:ring-sky-500/20 sm:min-h-[36px] sm:text-[13px]"
          />
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="Hapus pencarian"
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              ✕
            </button>
          )}
        </div>
        {filters}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. LoadingSkeleton & EmptyState                                            */
/* -------------------------------------------------------------------------- */

export function LoadingSkeleton({
  variant = 'row',
  count = 3,
  className = '',
}: {
  variant?: 'kpi' | 'card' | 'row' | 'text';
  count?: number;
  className?: string;
}) {
  const items = Array.from({ length: count }, (_, idx) => idx);
  if (variant === 'kpi') {
    return (
      <div className={`grid grid-cols-2 gap-3 lg:grid-cols-4 ${className}`}>
        {items.map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-4">
            <div className="h-3 w-20 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-24 rounded bg-slate-200" />
            <div className="mt-2 h-2.5 w-28 rounded bg-slate-100" />
          </div>
        ))}
      </div>
    );
  }
  if (variant === 'card') {
    return (
      <div className={`space-y-2.5 ${className}`}>
        {items.map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-4">
            <div className="h-4 w-36 rounded bg-slate-200" />
            <div className="mt-2.5 h-3 w-3/4 rounded bg-slate-100" />
            <div className="mt-2 h-3 w-1/2 rounded bg-slate-100" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={`space-y-2 ${className}`}>
      {items.map((i) => (
        <div
          key={i}
          className={`${variant === 'text' ? 'h-3.5' : 'h-11'} animate-pulse rounded-lg bg-slate-200/75`}
        />
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-slate-50/70 px-6 py-10 text-center ${className}`}
    >
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-400 shadow-xs ring-1 ring-slate-200">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-[#0F172A]">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-[#64748B]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. EnterpriseDataTable (Sticky Header, Sortable, Expandable)               */
/* -------------------------------------------------------------------------- */

export interface EnterpriseColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'center' | 'right';
  widthClass?: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T, index: number) => ReactNode;
}

export interface EnterpriseDataTableProps<T> {
  rows: T[];
  columns: EnterpriseColumn<T>[];
  getRowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  rowClassName?: (row: T) => string;
  onRowClick?: (row: T) => void;
  renderExpandedRow?: (row: T) => ReactNode;
  maxHeightClass?: string;
  className?: string;
}

export function EnterpriseDataTable<T>({
  rows,
  columns,
  getRowKey,
  loading = false,
  emptyTitle = 'Belum ada data',
  emptyDescription,
  rowClassName,
  onRowClick,
  renderExpandedRow,
  maxHeightClass = '',
  className = '',
}: EnterpriseDataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [expandedKey, setExpandedKey] = useState<string | number | null>(null);

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const getter = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      const cmp = String(va).localeCompare(String(vb), 'id');
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, columns, sortKey, sortDir]);

  function toggleSort(key: string) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  if (loading) {
    return <LoadingSkeleton variant="row" count={5} className={className} />;
  }

  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} className={className} />;
  }

  return (
    <div
      className={`overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white ${maxHeightClass} ${className}`}
    >
      <table className="min-w-full border-collapse text-left text-[13px]">
        <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-slate-50/95 backdrop-blur-xs">
          <tr>
            {renderExpandedRow && <th className="w-9 px-2 py-2.5" aria-label="Detail" />}
            {columns.map((col) => {
              const alignCls =
                col.align === 'right'
                  ? 'text-right'
                  : col.align === 'center'
                    ? 'text-center'
                    : 'text-left';
              return (
                <th
                  key={col.key}
                  className={`whitespace-nowrap px-3 py-2 text-[12px] font-bold tracking-tight text-[#334155] ${alignCls} ${col.widthClass || ''}`}
                >
                  {col.sortable && col.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                    >
                      <span>{col.header}</span>
                      <span className="text-[10px] text-slate-400" aria-hidden="true">
                        {sortKey === col.key ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E2E8F0]">
          {sortedRows.map((row, idx) => {
            const key = getRowKey(row, idx);
            const isExpanded = expandedKey === key;
            return (
              <Fragment key={key}>
                <tr
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors duration-150 hover:bg-slate-50/80 ${
                    onRowClick ? 'cursor-pointer' : ''
                  } ${rowClassName ? rowClassName(row) : ''}`}
                >
                  {renderExpandedRow && (
                    <td className="px-2 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedKey(isExpanded ? null : key);
                        }}
                        aria-label={isExpanded ? 'Tutup detail' : 'Lihat detail'}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70"
                      >
                        {isExpanded ? '▾' : '▸'}
                      </button>
                    </td>
                  )}
                  {columns.map((col) => {
                    const alignCls =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    return (
                      <td key={col.key} className={`px-3 py-2 align-middle ${alignCls}`}>
                        {col.render(row, idx)}
                      </td>
                    );
                  })}
                </tr>
                {renderExpandedRow && isExpanded && (
                  <tr className="bg-slate-50/60">
                    <td colSpan={columns.length + 1} className="px-4 py-3">
                      {renderExpandedRow(row)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. ModalDrawer, BottomSheet, ConfirmDialog & ToastNotification             */
/* -------------------------------------------------------------------------- */

export interface ModalDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  mode?: 'modal' | 'drawer';
  maxWidthClass?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function ModalDrawer({
  open,
  onClose,
  title,
  subtitle,
  mode = 'modal',
  maxWidthClass = 'max-w-2xl',
  footer,
  children,
}: ModalDrawerProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-50 flex bg-slate-950/55 backdrop-blur-[1px] ${
        mode === 'drawer' ? 'justify-end' : 'items-center justify-center p-3 sm:p-4'
      }`}
    >
      <div
        className={`flex max-h-[92vh] w-full flex-col overflow-hidden bg-white shadow-2xl ${
          mode === 'drawer'
            ? 'h-full max-h-none max-w-lg border-l border-[#E2E8F0]'
            : `${maxWidthClass} rounded-xl border border-[#E2E8F0]`
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-base font-bold text-[#0F172A]">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#64748B]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] bg-slate-50/70 px-4 py-3 sm:px-5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55"
    >
      <div className="safe-pb flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border-t border-[#E2E8F0] bg-white shadow-2xl">
        <div className="flex flex-col items-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
        </div>
        {title && (
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-2.5">
            <h2 id={titleId} className="text-sm font-bold text-[#0F172A]">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              ✕
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Konfirmasi',
  cancelLabel = 'Batal',
  danger = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
}) {
  return (
    <ModalDrawer
      open={open}
      onClose={loading ? () => undefined : onClose}
      title={title}
      maxWidthClass="max-w-md"
      footer={
        <>
          <ActionButton variant="secondary" size="sm" disabled={loading} onClick={onClose}>
            {cancelLabel}
          </ActionButton>
          <ActionButton
            variant={danger ? 'danger' : 'primary'}
            size="sm"
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </ActionButton>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-[#475569]">{message}</p>
    </ModalDrawer>
  );
}

export function ToastNotification({
  message,
  tone = 'info',
  onClose,
}: {
  message: string | null;
  tone?: StatusTone;
  onClose: () => void;
}) {
  if (!message) return null;
  const st = getStatusStyle(tone);
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 right-4 z-[70] flex max-w-sm items-center gap-3 rounded-xl border px-4 py-3 text-xs font-semibold shadow-lg lg:bottom-5 ${st.badge}`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} aria-hidden="true" />
      <span className="flex-1 leading-snug">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup notifikasi"
        className="rounded px-1.5 py-0.5 opacity-75 hover:bg-black/5 hover:opacity-100"
      >
        ✕
      </button>
    </div>
  );
}
