import type { ReactNode } from 'react'
import { Navigate } from 'react-router'
import { site } from '@/config/site'

/**
 * The card checkout pages exist only where card payment is offered. Elsewhere an old link or a typed
 * address lands on the bank transfer page. (The database refuses card payments by itself.)
 */
export function CardPaymentOnly({ children }: { children: ReactNode }) {
  if (!site.onlinePayment) return <Navigate to="/havale-bildirimi" replace />
  return <>{children}</>
}
