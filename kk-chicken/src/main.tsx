import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { CartProvider } from './context/CartContext'
import { ShopUIProvider } from './context/ShopUIContext'
import './index.css'

// App renders <RouterProvider> (createBrowserRouter in routes.tsx) —
// never wrap it in another <Router>.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ShopUIProvider>
      <CartProvider>
        <App />
      </CartProvider>
    </ShopUIProvider>
  </StrictMode>,
)
