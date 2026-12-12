import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Zap, Settings, Users, Package, BookOpen,
  History, FileText, ChevronRight, ShieldCheck, LogOut
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/authStore'

interface NavItem {
  to: string
  icon: React.ComponentType<{ className?: string }>
  label: string
  adminOnly?: boolean
}

const ENGINEER_NAV: NavItem[] = [
  { to: '/dashboard',       icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/bom/quick',       icon: Zap,             label: 'Quick BOM' },
  { to: '/bom/custom',      icon: FileText,        label: 'Custom BOM' },
  { to: '/bom/history',     icon: History,         label: 'BOM History' },
  { to: '/rules',           icon: BookOpen,        label: 'My Rules' },
  { to: '/catalogue',       icon: Package,         label: 'Catalogue' },
]

const ADMIN_NAV: NavItem[] = [
  { to: '/admin/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/admin/boms',      icon: FileText,        label: 'All BOMs' },
  { to: '/admin/catalogue', icon: Package,         label: 'Catalogue' },
  { to: '/admin/rules',     icon: BookOpen,        label: 'Global Rules' },
  { to: '/admin/users',     icon: Users,           label: 'Users' },
  { to: '/admin/settings',  icon: Settings,        label: 'Settings' },
]

export function Sidebar() {
  const { profile, signOut } = useAuthStore()
  const isAdmin = profile?.role === 'admin'
  const nav = isAdmin ? ADMIN_NAV : ENGINEER_NAV

  return (
    <aside className="w-56 shrink-0 bg-white border-r border-slate-200 flex flex-col h-screen sticky top-0">
      {/* Logo */}
      <div className="px-4 py-4 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-primary-700 rounded-md">
            <Zap className="h-4 w-4 text-white" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900 leading-none">Panel BOM</p>
            <p className="text-xs text-slate-400 mt-0.5">Wilo · VIT Pune</p>
          </div>
        </div>
      </div>

      {/* Role badge */}
      <div className="px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-xs font-semibold">
            {profile?.display_name?.[0]?.toUpperCase() ?? 'U'}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-800 truncate">{profile?.display_name ?? '—'}</p>
            <div className="flex items-center gap-1">
              {isAdmin ? (
                <ShieldCheck className="h-3 w-3 text-primary-600" />
              ) : null}
              <span className="text-xs text-slate-500 capitalize">{profile?.role}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
        {nav.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn('nav-item', isActive && 'nav-item-active')
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="text-sm">{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Sign out */}
      <div className="px-3 py-3 border-t border-slate-100">
        <button
          onClick={signOut}
          className="nav-item w-full text-red-600 hover:bg-red-50 hover:text-red-700"
        >
          <LogOut className="h-4 w-4" />
          <span className="text-sm">Sign Out</span>
        </button>
      </div>
    </aside>
  )
}
