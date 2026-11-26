import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react'
import type { Product } from '@/types/domain'
import { snapWeight } from '@/lib/validation'

/**
 * Cart with per-item weights + localStorage persistence (Architecture §9, M2).
 *
 * WEIGHT VALIDATION RULES (owner FINAL rules, v4):
 *  - MINIMUM is PER PRODUCT: every SELECTED product must independently be
 *    >= 1 KG (1000 g). 500 g Leg + 500 g Breast is NOT allowed; 1 KG Leg +
 *    1 KG Breast is allowed; combined minimum with both products = 2 KG.
 *    A product is either unselected (0) or between 1 KG and 30 KG.
 *  - MAXIMUM per product: 30 KG. Maximum COMBINED cart weight: 30 KG —
 *    e.g. Leg 30 alone OK, Breast 30 alone OK, Leg 15 + Breast 15 OK,
 *    Leg 28 + Breast 2 OK, Leg 29 + Breast 2 BLOCKED, Leg 30 + Breast 30
 *    BLOCKED.
 *  - Quantity increments: 250 g (product.step_g), snapped to the grid.
 *
 * The client only DISPLAYS and pre-validates — the server re-checks every
 * rule authoritatively at create-order (§4.2).
 */

export interface CartItem {
  product: Product
  /** snapped to the product's step grid, always >= MIN_PER_PRODUCT_G */
  weightG: number
}

/** Owner FINAL rule: each selected product must be at least 1 KG. */
export const MIN_PER_PRODUCT_G = 1000
/** Owner FINAL rule: an individual product can never exceed 30 KG. */
export const MAX_PER_PRODUCT_G = 30000
/** Owner FINAL rule: the combined cart can never exceed 30 KG. */
export const MAX_CART_G = 30000

interface CartState {
  items: CartItem[]
}

type CartAction =
  | { type: 'set-weight'; productId: string; weightG: number }
  | { type: 'add'; product: Product; weightG: number }
  | { type: 'remove'; productId: string }
  | { type: 'clear' }

/**
 * Highest weight a given product may take in THIS cart:
 * its own 30 KG cap, lowered by everything else already in the cart
 * (combined 30 KG cap). Can drop below the 1 KG minimum when the rest of
 * the cart is nearly full — callers must treat that as "cannot increase".
 */
export function maxAllowedForItems(items: CartItem[], productId: string): number {
  const otherTotal = items
    .filter((i) => i.product.id !== productId)
    .reduce((sum, i) => sum + i.weightG, 0)
  return Math.min(MAX_PER_PRODUCT_G, MAX_CART_G - otherTotal)
}

function clampToRules(weightG: number, stepG: number, maxAllowedG: number): number {
  // snapWeight clamps to [minWeightG, maxWeightG]; here the product min is
  // the FINAL 1 KG per-product floor.
  return snapWeight(weightG, stepG, MIN_PER_PRODUCT_G, maxAllowedG)
}

function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'set-weight': {
      const maxAllowedG = maxAllowedForItems(state.items, action.productId)
      if (maxAllowedG < MIN_PER_PRODUCT_G) return state // cart full — reject
      const items = state.items.map((i) => {
        if (i.product.id !== action.productId) return i
        return {
          ...i,
          weightG: clampToRules(action.weightG, i.product.step_g, maxAllowedG),
        }
      })
      return { items }
    }
    case 'add': {
      const existing = state.items.find((i) => i.product.id === action.product.id)
      if (existing) {
        // product already in cart — treat "add" as an update of its weight
        return cartReducer(state, {
          type: 'set-weight',
          productId: action.product.id,
          weightG: action.weightG,
        })
      }
      const maxAllowedG = maxAllowedForItems(state.items, action.product.id)
      if (maxAllowedG < MIN_PER_PRODUCT_G) return state // 30 KG cart full — reject
      const weightG = clampToRules(action.weightG, action.product.step_g, maxAllowedG)
      return { items: [...state.items, { product: action.product, weightG }] }
    }
    case 'remove':
      return { items: state.items.filter((i) => i.product.id !== action.productId) }
    case 'clear':
      return { items: [] }
  }
}

const STORAGE_KEY = 'kk-cart-v1'

/** Load persisted cart; tolerate corrupt/foreign data by starting empty. */
function loadInitial(): CartState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { items: [] }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return { items: [] }
    const items = parsed.filter(
      (i): i is CartItem =>
        typeof i === 'object' &&
        i !== null &&
        typeof (i as CartItem).weightG === 'number' &&
        typeof (i as CartItem).product === 'object' &&
        (i as CartItem).product !== null,
    )
    return { items }
  } catch {
    return { items: [] }
  }
}

interface CartContextValue {
  items: CartItem[]
  /** total combined cart weight in grams — capped at MAX_CART_G (30 KG) */
  totalWeightG: number
  /** display-only subtotal; server re-prices authoritatively (§4.2) */
  subtotal: number
  /** selected products below the 1 KG per-product minimum (e.g. stale cart) */
  itemsBelowMinimum: CartItem[]
  /** true when the combined cart exceeds the 30 KG maximum */
  exceedsCartMax: boolean
  /** grams over the 30 KG combined cap; 0 when within it */
  gramsOverCartMax: number
  /** checkout allowed: non-empty cart, every product >= 1 KG, total <= 30 KG */
  canCheckout: boolean
  /** highest weight this product may take given the rest of the cart */
  maxAllowedFor: (productId: string) => number
  setWeight: (productId: string, weightG: number) => void
  addItem: (product: Product, weightG: number) => void
  removeItem: (productId: string) => void
  clear: () => void
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, undefined, loadInitial)

  // persist across refresh (M2 acceptance criterion)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items))
    } catch {
      // storage full/unavailable — cart still works in-memory
    }
  }, [state])

  const value = useMemo<CartContextValue>(() => {
    const totalWeightG = state.items.reduce((sum, i) => sum + i.weightG, 0)
    const subtotal = state.items.reduce(
      (sum, i) => sum + (i.product.price_per_kg * i.weightG) / 1000,
      0,
    )
    const itemsBelowMinimum = state.items.filter((i) => i.weightG < MIN_PER_PRODUCT_G)
    const exceedsCartMax = totalWeightG > MAX_CART_G
    return {
      items: state.items,
      totalWeightG,
      subtotal,
      itemsBelowMinimum,
      exceedsCartMax,
      gramsOverCartMax: Math.max(0, totalWeightG - MAX_CART_G),
      canCheckout: state.items.length > 0 && itemsBelowMinimum.length === 0 && !exceedsCartMax,
      maxAllowedFor: (productId: string) => maxAllowedForItems(state.items, productId),
      setWeight: (productId, weightG) => dispatch({ type: 'set-weight', productId, weightG }),
      addItem: (product, weightG) => dispatch({ type: 'add', product, weightG }),
      removeItem: (productId) => dispatch({ type: 'remove', productId }),
      clear: () => dispatch({ type: 'clear' }),
    }
  }, [state])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>')
  return ctx
}
