import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Users, Plus, ShieldCheck, UserCheck, UserX } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Input'
import { Card } from '@/components/ui/Card'
import { StatusBadge, Badge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { Modal } from '@/components/ui/Modal'
import { formatDate } from '@/lib/utils'
import type { UserProfile } from '@/types'

const schema = z.object({
  email:        z.string().email(),
  display_name: z.string().min(2),
  role:         z.enum(['admin', 'engineer']),
  department:   z.string().optional(),
  employee_id:  z.string().optional(),
  password:     z.string().min(8),
})
type FormValues = z.infer<typeof schema>

export default function UsersPage() {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)

  const { data: users, isLoading } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.get<UserProfile[]>('/auth/users').then(r => r.data),
  })

  const createMutation = useMutation({
    mutationFn: (data: FormValues) => api.post('/auth/users', data).then(r => r.data),
    onSuccess: () => { toast.success('User created'); qc.invalidateQueries({ queryKey: ['admin-users'] }); setOpen(false) },
    onError: (e: Error) => toast.error(e.message),
  })

  const toggleMutation = useMutation({
    mutationFn: ({ uid, is_active }: { uid: string; is_active: boolean }) =>
      api.patch(`/auth/users/${uid}`, { is_active }).then(r => r.data),
    onSuccess: () => { toast.success('User updated'); qc.invalidateQueries({ queryKey: ['admin-users'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  const { register, handleSubmit, formState: { errors, isSubmitting }, reset } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { role: 'engineer' },
  })

  const onSubmit = (values: FormValues) => createMutation.mutate(values)

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="section-header">
        <h1 className="flex items-center gap-2"><Users className="h-5 w-5 text-primary-600" /> User Management</h1>
        <Button onClick={() => { setOpen(true); reset() }}><Plus className="h-4 w-4" /> Add User</Button>
      </div>

      <Card>
        <div className="overflow-x-auto">
          {isLoading ? <PageLoader /> : !users?.length ? (
            <EmptyState icon={Users} title="No users" className="py-10" />
          ) : (
            <table className="data-table">
              <thead>
                <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.uid}>
                    <td className="font-medium text-slate-900 flex items-center gap-2">
                      <div className="h-6 w-6 rounded-full bg-primary-100 text-primary-700 text-xs flex items-center justify-center font-semibold shrink-0">
                        {u.display_name[0]?.toUpperCase()}
                      </div>
                      {u.display_name}
                    </td>
                    <td className="text-slate-500">{u.email}</td>
                    <td>
                      <span className="flex items-center gap-1 text-sm">
                        {u.role === 'admin' && <ShieldCheck className="h-3.5 w-3.5 text-primary-600" />}
                        <span className="capitalize">{u.role}</span>
                      </span>
                    </td>
                    <td>
                      <Badge status={u.is_active ? 'approved' : 'archived'}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="text-xs text-slate-500">{formatDate(u.created_at)}</td>
                    <td>
                      <button
                        className="btn-ghost btn-sm flex items-center gap-1"
                        onClick={() => toggleMutation.mutate({ uid: u.uid, is_active: !u.is_active })}
                      >
                        {u.is_active
                          ? <><UserX className="h-3.5 w-3.5" /> Deactivate</>
                          : <><UserCheck className="h-3.5 w-3.5" /> Activate</>}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Create User">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <Input label="Full Name"     error={errors.display_name?.message} {...register('display_name')} />
          <Input label="Email"         error={errors.email?.message}        {...register('email')} type="email" />
          <Input label="Password"      error={errors.password?.message}     {...register('password')} type="password" />
          <Select
            label="Role"
            options={[{ value: 'engineer', label: 'Engineer' }, { value: 'admin', label: 'Administrator' }]}
            {...register('role')}
          />
          <Input label="Department (optional)" {...register('department')} />
          <Input label="Employee ID (optional)" {...register('employee_id')} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create User</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
