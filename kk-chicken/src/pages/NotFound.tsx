import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <main className="min-h-[60vh] flex flex-col items-center justify-center px-6 text-center">
      <h1 className="font-display text-3xl font-extrabold text-kk-ink">Page not found</h1>
      <p className="mt-3 text-kk-ink-2">The page you asked for doesn't exist.</p>
      <Link to="/" className="btn-primary mt-8">
        Back to home
      </Link>
    </main>
  )
}
