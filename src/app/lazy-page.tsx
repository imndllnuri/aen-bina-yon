import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { PageLoading } from '@/components/PageLoading'

// Speed: a page made with lazyPage is downloaded only when somebody opens it (its own small file), so a visitor of
// the home page does not download the admin and resident screens.

/** `lazyPage(() => import('./X').then((m) => m.X))`: the page keeps its own props type. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- React.lazy itself is typed with ComponentType<any>
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<T>) {
  return lazy(async () => ({ default: await load() }))
}

/** Wraps a lazy page so the layout around it stays on screen while it loads. */
export function page(node: ReactNode) {
  return <Suspense fallback={<PageLoading />}>{node}</Suspense>
}
