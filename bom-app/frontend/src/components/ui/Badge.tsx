import React from 'react'
import { cn, statusColor } from '@/lib/utils'

interface BadgeProps {
  status?: string
  className?: string
  children: React.ReactNode
}

export function Badge({ status, className, children }: BadgeProps) {
  return (
    <span className={cn('badge', status ? statusColor(status) : 'badge-slate', className)}>
      {children}
    </span>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    draft:        'Draft',
    under_review: 'Under Review',
    approved:     'Approved',
    rejected:     'Rejected',
    archived:     'Archived',
    matched:      'Matched',
    missing:      'Missing',
    unverified:   'Unverified',
    manual:       'Manual',
    incompatible: 'Incompatible',
    requires_review: 'Needs Review',
  }
  return <Badge status={status}>{labels[status] ?? status}</Badge>
}
