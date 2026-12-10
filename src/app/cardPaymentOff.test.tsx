import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@/components/theme/ThemeProvider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AUTH_QUERY_KEY, type AuthState } from '@/lib/auth'
import { anonymousState, signedInState } from '@/test/render'
import { routes } from './routes'

// A copy of the portal that takes bank transfers only (site.onlinePayment = false).
vi.mock('@/config/site', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/config/site')>()
  return { site: { ...original.site, onlinePayment: false, bankAccounts: [] } }
})

const api = vi.hoisted(() => ({ fetchMyUnits: vi.fn(), fetchMyName: vi.fn(), fetchBalance: vi.fn(), fetchLedger: vi.fn(), fetchMyPayments: vi.fn() }))
vi.mock('@/features/resident/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/resident/api')>()), ...api }))

function open(path: string, authState: AuthState) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  queryClient.setQueryData(AUTH_QUERY_KEY, authState)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  )
  return router
}

const resident = () => signedInState(['resident'])
const line = {
  id: 'l1', typeName: 'Aidat', description: null, period: '2026-09-01', dueDate: '2026-09-15',
  amountKurus: 150000, paidKurus: 0, remainingKurus: 150000, status: 'overdue' as const, createdAt: '2026-09-01T00:00:00Z', runningKurus: 150000,
}

beforeEach(() => {
  api.fetchMyUnits.mockResolvedValue([{ unitId: 'u1', doorNo: '1', blockName: 'A Blok', siteName: 'Örnek Sitesi', relations: ['owner'] }])
  api.fetchMyName.mockResolvedValue('Ayşe Kaya')
  api.fetchBalance.mockResolvedValue({ lineCount: 1, chargedKurus: 150000, paidKurus: 0, balanceKurus: 150000, overdueKurus: 150000, overdueCount: 1, nextDueDate: '2026-09-15' })
  api.fetchLedger.mockResolvedValue([line])
  api.fetchMyPayments.mockResolvedValue([])
})

describe('card payment switched off: public pages', () => {
  it.each(['/', '/hizmetler', '/hizmetler/aidat-ve-tahsilat', '/sss'])('does not offer or mention card payment on %s', async (path) => {
    open(path, anonymousState)
    await screen.findByRole('heading', { level: 1 }) // the page file has arrived (pages load on demand)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/[Hh]avale/)
    expect(text).not.toMatch(/kartla|online ödeme|çevrimiçi ödeme|aidat öde/i)
    expect(document.querySelector('a[href="/odeme"]')).toBeNull()
  })

  it('names bank transfer as the only way to pay in the distance sales text', async () => {
    open('/mesafeli-satis', anonymousState)
    await screen.findByRole('heading', { level: 1 })
    expect(document.body.textContent).toContain('Ödeme havale / EFT ile yapılır.')
    expect(document.body.textContent).not.toContain('kredi veya banka kartı')
  })

  it('leaves the bank account block out of the footer when there is no company account', () => {
    open('/', anonymousState)
    expect(screen.queryByRole('heading', { name: 'Banka Hesapları' })).not.toBeInTheDocument()
  })

  it('does not promise expense or cash box reports', () => {
    for (const path of ['/', '/hizmetler', '/hizmetler/muhasebe-ve-raporlama']) {
      open(path, anonymousState)
      expect(document.body.textContent).not.toMatch(/gider ve kasa|kasa rapor/i)
      cleanup()
    }
  })
})

describe('card payment switched off: resident panel', () => {
  it.each(['/odeme', '/odeme/3d', '/odeme/sonuc?id=x'])('sends %s to the bank transfer page', async (path) => {
    const router = open(path, resident())
    await waitFor(() => expect(router.state.location.pathname).toBe('/havale-bildirimi'))
  })

  it('offers "Havale Bildir" instead of paying by card on the home page, and has no menu entry for it', async () => {
    open('/panel', resident())
    expect(await screen.findByText('Havale ya da EFT ile ödeyin, sonra “Havale Bildir” sayfasından dekontu yükleyin.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hemen Öde' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^(Ödeme Yap|Öde)$/ })).not.toBeInTheDocument()
    expect(document.querySelector('a[href="/odeme"]')).toBeNull()
    // the phone's tab bar offers the bank transfer in that place
    expect(screen.getByRole('link', { name: 'Havale' })).toHaveAttribute('href', '/havale-bildirimi')
  })

  it('lets the resident add up lines, then leads to the bank transfer page', async () => {
    const user = userEvent.setup()
    const router = open('/borclarim', resident())
    await user.click(await screen.findByRole('checkbox', { name: /Aidat Eylül 2026 seç/ }))
    expect(screen.queryByRole('button', { name: /Seçilenleri Öde/ })).not.toBeInTheDocument()
    const bar = screen.getByText((_, element) => element?.tagName === 'P' && /borç seçildi/.test(element.textContent ?? ''))
    expect(bar).toHaveTextContent('₺1.500,00')
    await user.click(screen.getByRole('button', { name: 'Havale Bildir' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/havale-bildirimi'))
  })
})
