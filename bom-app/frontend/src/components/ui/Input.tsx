import React from 'react'
import { cn } from '@/lib/utils'

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className, id, ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
    return (
      <div>
        {label && <label htmlFor={inputId} className="field-label">{label}</label>}
        <input
          ref={ref}
          id={inputId}
          className={cn('field-input', error && 'border-red-400 focus:ring-red-500', className)}
          {...props}
        />
        {error && <p className="field-error">{error}</p>}
        {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      </div>
    )
  }
)
Input.displayName = 'Input'

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  options: { value: string; label: string }[]
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, options, className, id, ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
    return (
      <div>
        {label && <label htmlFor={inputId} className="field-label">{label}</label>}
        <select
          ref={ref}
          id={inputId}
          className={cn('field-input', error && 'border-red-400', className)}
          {...props}
        >
          {options.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        {error && <p className="field-error">{error}</p>}
      </div>
    )
  }
)
Select.displayName = 'Select'
