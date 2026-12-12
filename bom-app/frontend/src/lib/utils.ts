import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(date: string | Date | undefined): string {
  if (!date) return '—'
  return new Date(date).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}

export function formatDateTime(date: string | Date | undefined): string {
  if (!date) return '—'
  return new Date(date).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

export function statusColor(status: string): string {
  const map: Record<string, string> = {
    draft:        'badge-slate',
    under_review: 'badge-yellow',
    approved:     'badge-green',
    rejected:     'badge-red',
    archived:     'badge-slate',
    matched:      'badge-green',
    missing:      'badge-red',
    unverified:   'badge-yellow',
    manual:       'badge-blue',
    incompatible: 'badge-red',
    requires_review: 'badge-yellow',
  }
  return map[status] ?? 'badge-slate'
}

export function starterLabel(type: string): string {
  const map: Record<string, string> = {
    DOL:        'Direct Online (DOL)',
    STAR_DELTA: 'Star-Delta',
    VFD:        'Variable Frequency Drive',
    auto:       'Auto-select',
  }
  return map[type] ?? type
}

export function truncate(str: string, n: number): string {
  return str.length > n ? str.slice(0, n - 1) + '…' : str
}
