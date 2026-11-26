import { createContext, useContext, useState, type ReactNode } from 'react'

/**
 * UI-only state: cart drawer open/close. Shared so the header cart button,
 * the sticky cart bar and the drawer itself stay in sync.
 */
interface ShopUIContextValue {
  isCartOpen: boolean
  openCart: () => void
  closeCart: () => void
}

const ShopUIContext = createContext<ShopUIContextValue | null>(null)

export function ShopUIProvider({ children }: { children: ReactNode }) {
  const [isCartOpen, setIsCartOpen] = useState(false)
  return (
    <ShopUIContext.Provider
      value={{
        isCartOpen,
        openCart: () => setIsCartOpen(true),
        closeCart: () => setIsCartOpen(false),
      }}
    >
      {children}
    </ShopUIContext.Provider>
  )
}

export function useShopUI(): ShopUIContextValue {
  const ctx = useContext(ShopUIContext)
  if (!ctx) throw new Error('useShopUI must be used inside <ShopUIProvider>')
  return ctx
}
