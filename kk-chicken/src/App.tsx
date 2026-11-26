import { RouterProvider } from 'react-router-dom'
import { routes } from './routes'

/**
 * App shell. Actual screens arrive in M2 (storefront) — M1a is the
 * foundation only, so the router just points at the placeholder Home.
 */
export default function App() {
  return <RouterProvider router={routes} />
}
