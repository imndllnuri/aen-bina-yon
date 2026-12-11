import {
  CreditCard,
  House,
  Landmark,
  LogOut,
  Megaphone,
  Receipt,
  User,
  Wallet,
  Wrench,
} from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router'
import { BrandLogo } from '@/components/BrandLogo'
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { SidebarNav, type NavGroup, type NavItem } from '@/components/nav/SidebarNav'
import { SignedInAs } from '@/components/SignedInAs'
import { ThemeToggle } from '@/components/theme/ThemeToggle'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { site } from '@/config/site'
import { useSignOut } from '@/lib/auth'
import { cn } from '@/lib/utils'

function sidebarGroupsFor(onlinePayment: boolean): NavGroup[] {
  return [
    {
      items: [
        { to: '/panel', label: 'Ana Sayfa', icon: House, end: true },
        { to: '/borclarim', label: 'Borçlarım', icon: Wallet },
        ...(onlinePayment ? [{ to: '/odeme', label: 'Ödeme Yap', icon: CreditCard }] : []),
        { to: '/odemelerim', label: 'Ödemelerim', icon: Receipt },
        { to: '/havale-bildirimi', label: 'Havale Bildir', icon: Landmark },
        { to: '/duyurular', label: 'Duyurular', icon: Megaphone },
        { to: '/taleplerim', label: 'Taleplerim', icon: Wrench },
        { to: '/profil', label: 'Profil', icon: User },
      ],
    },
  ]
}

// Phones get a bottom tab bar with the five most used pages (plan, section 7).
function tabsFor(onlinePayment: boolean): NavItem[] {
  return [
    { to: '/panel', label: 'Ana Sayfa', icon: House, end: true },
    { to: '/borclarim', label: 'Borçlarım', icon: Wallet },
    onlinePayment ? { to: '/odeme', label: 'Öde', icon: CreditCard } : { to: '/havale-bildirimi', label: 'Havale', icon: Landmark },
    { to: '/duyurular', label: 'Duyurular', icon: Megaphone },
    { to: '/taleplerim', label: 'Talepler', icon: Wrench },
  ]
}

export function ResidentLayout() {
  const signOut = useSignOut()
  const sidebarGroups = sidebarGroupsFor(site.onlinePayment)
  const tabs = tabsFor(site.onlinePayment)

  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <aside className="hidden w-64 shrink-0 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 backdrop-blur-xl md:flex print:hidden">
        <BrandLogo to="/panel" />
        <SidebarNav groups={sidebarGroups} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border/60 bg-background/55 px-4 backdrop-blur-xl print:hidden">
          <div className="md:hidden">
            <BrandLogo to="/panel" />
          </div>
          {site.demo && (
            <Badge variant="outline" className="border-highlight text-foreground">
              Demo
            </Badge>
          )}
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell to="/bildirimler" />
            <Button asChild variant="ghost" size="icon" className="md:hidden">
              <Link to="/profil" aria-label="Profilim">
                <User />
              </Link>
            </Button>
            <SignedInAs />
            <ThemeToggle />
            <Button variant="ghost" onClick={() => void signOut()}>
              <LogOut /> <span className="max-[400px]:sr-only">Çıkış</span>
            </Button>
          </div>
        </header>

        {/* pb-20: keep content clear of the bottom tab bar on phones */}
        <main className="flex-1 pb-20 md:pb-0 print:pb-0">
          <Outlet />
        </main>

        <nav
          aria-label="Alt menü"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border/60 bg-background/75 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden print:hidden"
        >
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-medium outline-none',
                  'focus-visible:ring-3 focus-visible:ring-ring/50',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              <tab.icon className="size-5" aria-hidden="true" />
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}
