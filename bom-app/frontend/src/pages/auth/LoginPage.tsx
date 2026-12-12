import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Zap, AlertCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/store/authStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

const schema = z.object({
  email:    z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
})
type FormValues = z.infer<typeof schema>

export default function LoginPage() {
  const navigate = useNavigate()
  const { signIn, profile } = useAuthStore()
  const [authError, setAuthError] = useState('')

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async (values: FormValues) => {
    setAuthError('')
    try {
      await signIn(values.email, values.password)
      const role = useAuthStore.getState().profile?.role
      navigate(role === 'admin' ? '/admin/dashboard' : '/dashboard', { replace: true })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in failed'
      if (msg.includes('wrong-password') || msg.includes('user-not-found') || msg.includes('invalid')) {
        setAuthError('Invalid email or password.')
      } else if (msg.includes('too-many-requests')) {
        setAuthError('Too many attempts. Try again later.')
      } else {
        setAuthError(msg)
      }
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Left branding panel */}
      <div className="hidden lg:flex lg:w-96 bg-primary-800 flex-col justify-between p-10 text-white">
        <div>
          <div className="flex items-center gap-3 mb-12">
            <div className="p-2 bg-white/10 rounded-lg">
              <Zap className="h-6 w-6" />
            </div>
            <div>
              <p className="font-semibold text-lg leading-tight">Panel BOM Generator</p>
              <p className="text-xs text-primary-200">Wilo · VIT Pune</p>
            </div>
          </div>
          <h1 className="text-3xl font-bold leading-snug text-white">
            Intelligent Electrical Panel Configuration
          </h1>
          <p className="mt-4 text-primary-200 text-sm leading-relaxed">
            AI and ML-powered Bill of Materials generation for electrical control panels.
            Fast. Accurate. Engineered.
          </p>
        </div>
        <div className="space-y-3">
          {['Quick BOM from engineering rules', 'ML product recommendations', 'Natural language customization', 'Professional PDF / Excel export'].map(f => (
            <div key={f} className="flex items-center gap-2 text-sm text-primary-100">
              <div className="h-1.5 w-1.5 rounded-full bg-primary-300" />
              {f}
            </div>
          ))}
        </div>
      </div>

      {/* Login form */}
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8">
            <h2 className="text-2xl font-semibold text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">Use your engineer or administrator account.</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input
              label="Email address"
              type="email"
              autoComplete="email"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              error={errors.password?.message}
              {...register('password')}
            />

            {authError && (
              <div className="flex items-center gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {authError}
              </div>
            )}

            <Button type="submit" className="w-full" loading={isSubmitting}>
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-xs text-slate-400 text-center">
            Account provisioning is managed by an administrator.
          </p>
        </div>
      </div>
    </div>
  )
}
