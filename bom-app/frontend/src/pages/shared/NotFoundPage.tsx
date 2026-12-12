import { Link } from 'react-router-dom'

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="text-center">
        <p className="text-6xl font-mono font-bold text-slate-200 mb-4">404</p>
        <h2 className="text-xl font-semibold text-slate-700 mb-2">Page not found</h2>
        <p className="text-sm text-slate-500 mb-6">The page you're looking for doesn't exist.</p>
        <Link to="/" className="btn-primary">Go to Dashboard</Link>
      </div>
    </div>
  )
}
