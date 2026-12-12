import React from 'react'
import { cn } from '@/lib/utils'

interface CardProps {
  className?: string
  children: React.ReactNode
}

export function Card({ className, children }: CardProps) {
  return <div className={cn('card', className)}>{children}</div>
}

export function CardHeader({ className, children }: CardProps) {
  return <div className={cn('card-header', className)}>{children}</div>
}

export function CardBody({ className, children }: CardProps) {
  return <div className={cn('card-body', className)}>{children}</div>
}

interface StatCardProps {
  label: string
  value: string | number
  icon?: React.ReactNode
  trend?: string
  className?: string
}

export function StatCard({ label, value, icon, trend, className }: StatCardProps) {
  return (
    <div className={cn('stat-card', className)}>
      <div className="flex items-start justify-between">
        <p className="stat-label">{label}</p>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <p className="stat-value">{value}</p>
      {trend && <p className="mt-1 text-xs text-slate-500">{trend}</p>}
    </div>
  )
}
