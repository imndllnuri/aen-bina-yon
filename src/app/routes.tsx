import type { RouteObject } from 'react-router'
import { PublicLayout } from '@/app/layouts/PublicLayout'
import { NotFound } from '@/features/NotFound'
import { CardPaymentOnly } from '@/features/resident/components/CardPaymentOnly'
import { Home } from '@/features/public/Home'
import { RequireRole } from '@/lib/auth-guard'
import { lazyPage, page } from './lazy-page'

// Only the public layout, the home page and the 404 page are in the main file. Every other page, the login pages and
// the admin and resident layouts are downloaded when they are opened (see lazy-page.tsx).



const ForgotPassword = lazyPage(() => import('@/features/auth/ForgotPassword').then((m) => m.ForgotPassword))
const SetPassword = lazyPage(() => import('@/features/auth/SetPassword').then((m) => m.SetPassword))
const AdminAnnouncementsPage = lazyPage(() => import('@/features/admin/AnnouncementsPage').then((m) => m.AdminAnnouncementsPage))
const AdminDashboardPage = lazyPage(() => import('@/features/admin/DashboardPage').then((m) => m.AdminDashboardPage))
const AuditPage = lazyPage(() => import('@/features/admin/AuditPage').then((m) => m.AuditPage))
const AdminsPage = lazyPage(() => import('@/features/admin/AdminsPage').then((m) => m.AdminsPage))
const LateFeesPage = lazyPage(() => import('@/features/admin/LateFeesPage').then((m) => m.LateFeesPage))
const ContactMessagesPage = lazyPage(() => import('@/features/admin/ContactMessagesPage').then((m) => m.ContactMessagesPage))
const QuoteRequestsPage = lazyPage(() => import('@/features/admin/QuoteRequestsPage').then((m) => m.QuoteRequestsPage))
const ReportsPage = lazyPage(() => import('@/features/admin/ReportsPage').then((m) => m.ReportsPage))
const SettingsPage = lazyPage(() => import('@/features/admin/SettingsPage').then((m) => m.SettingsPage))
const BlockDetailPage = lazyPage(() => import('@/features/admin/BlockDetailPage').then((m) => m.BlockDetailPage))
const SiteDetailPage = lazyPage(() => import('@/features/admin/SiteDetailPage').then((m) => m.SiteDetailPage))
const SitesPage = lazyPage(() => import('@/features/admin/SitesPage').then((m) => m.SitesPage))
const BorclandirmaPage = lazyPage(() => import('@/features/admin/BorclandirmaPage').then((m) => m.BorclandirmaPage))
const AdminPaymentsPage = lazyPage(() => import('@/features/admin/PaymentsPage').then((m) => m.AdminPaymentsPage))
const AdminRequestDetailPage = lazyPage(() => import('@/features/admin/RequestDetailPage').then((m) => m.AdminRequestDetailPage))
const AdminRequestsPage = lazyPage(() => import('@/features/admin/RequestsPage').then((m) => m.AdminRequestsPage))
const ResidentsPage = lazyPage(() => import('@/features/admin/ResidentsPage').then((m) => m.ResidentsPage))
const StaffPage = lazyPage(() => import('@/features/admin/StaffPage').then((m) => m.StaffPage))
const StaffPayrollPage = lazyPage(() => import('@/features/admin/StaffPayrollPage').then((m) => m.StaffPayrollPage))
const TransferApprovalsPage = lazyPage(() => import('@/features/admin/TransferApprovalsPage').then((m) => m.TransferApprovalsPage))
const UnitsPage = lazyPage(() => import('@/features/admin/UnitsPage').then((m) => m.UnitsPage))
const NotificationsPage = lazyPage(() => import('@/features/notifications/NotificationsPage').then((m) => m.NotificationsPage))
const AnnouncementsPage = lazyPage(() => import('@/features/resident/AnnouncementsPage').then((m) => m.AnnouncementsPage))
const CheckoutPage = lazyPage(() => import('@/features/resident/CheckoutPage').then((m) => m.CheckoutPage))
const DebtsPage = lazyPage(() => import('@/features/resident/DebtsPage').then((m) => m.DebtsPage))
const PanelPage = lazyPage(() => import('@/features/resident/PanelPage').then((m) => m.PanelPage))
const PaymentResultPage = lazyPage(() => import('@/features/resident/PaymentResultPage').then((m) => m.PaymentResultPage))
const PaymentsPage = lazyPage(() => import('@/features/resident/PaymentsPage').then((m) => m.PaymentsPage))
const RequestCreatePage = lazyPage(() => import('@/features/resident/RequestCreatePage').then((m) => m.RequestCreatePage))
const RequestDetailPage = lazyPage(() => import('@/features/resident/RequestDetailPage').then((m) => m.RequestDetailPage))
const RequestsPage = lazyPage(() => import('@/features/resident/RequestsPage').then((m) => m.RequestsPage))
const ThreeDSecurePage = lazyPage(() => import('@/features/resident/ThreeDSecurePage').then((m) => m.ThreeDSecurePage))
const TransferNoticePage = lazyPage(() => import('@/features/resident/TransferNoticePage').then((m) => m.TransferNoticePage))
const About = lazyPage(() => import('@/features/public/About').then((m) => m.About))
const Contact = lazyPage(() => import('@/features/public/Contact').then((m) => m.Contact))
const ProfilePage = lazyPage(() => import('@/features/profile/ProfilePage').then((m) => m.ProfilePage))
const Kvkk = lazyPage(() => import('@/features/public/Kvkk').then((m) => m.Kvkk))
const Quote = lazyPage(() => import('@/features/public/Quote').then((m) => m.Quote))
const Cookies = lazyPage(() => import('@/features/public/legal/Cookies').then((m) => m.Cookies))
const DistanceSales = lazyPage(() => import('@/features/public/legal/DistanceSales').then((m) => m.DistanceSales))
const Faq = lazyPage(() => import('@/features/public/legal/Faq').then((m) => m.Faq))
const Kmk = lazyPage(() => import('@/features/public/legal/Kmk').then((m) => m.Kmk))
const ServiceDetail = lazyPage(() => import('@/features/public/ServiceDetail').then((m) => m.ServiceDetail))
const Services = lazyPage(() => import('@/features/public/Services').then((m) => m.Services))

const AdminLayout = lazyPage(() => import('@/app/layouts/AdminLayout').then((m) => m.AdminLayout))
const ResidentLayout = lazyPage(() => import('@/app/layouts/ResidentLayout').then((m) => m.ResidentLayout))
const Login = lazyPage(() => import('@/features/auth/Login').then((m) => m.Login))

/**
 * Route table (plan, section 15, step 8). Kept separate from the router so tests can
 * run the same routes in memory. Hash routing means no server rewrites are needed on
 * GitHub Pages: refreshing /#/borclarim always loads index.html.
 */
export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/hizmetler', element: page(<Services />) },
      { path: '/hizmetler/:slug', element: page(<ServiceDetail />) },
      { path: '/teklif-al', element: page(<Quote />) },
      { path: '/hakkimizda', element: page(<About />) },
      { path: '/iletisim', element: page(<Contact />) },
      { path: '/kvkk', element: page(<Kvkk />) },
      { path: '/sss', element: page(<Faq />) },
      { path: '/cerez-politikasi', element: page(<Cookies />) },
      { path: '/mesafeli-satis', element: page(<DistanceSales />) },
      { path: '/kat-mulkiyeti-kanunu', element: page(<Kmk />) },
      { path: '/giris', element: page(<Login />) },
      { path: '/sifremi-unuttum', element: page(<ForgotPassword />) },
      { path: '/sifre-yenile', element: page(<SetPassword mode="recovery" />) },
      { path: '/auth/onay', element: page(<SetPassword mode="invite" />) },
    ],
  },
  {
    element: (
      <RequireRole role="resident">
        {page(<ResidentLayout />)}
      </RequireRole>
    ),
    children: [
      { path: '/panel', element: page(<PanelPage />) },
      { path: '/borclarim', element: page(<DebtsPage />) },
      { path: '/odeme', element: page(<CardPaymentOnly><CheckoutPage /></CardPaymentOnly>) },
      { path: '/odeme/3d', element: page(<CardPaymentOnly><ThreeDSecurePage /></CardPaymentOnly>) },
      { path: '/odeme/sonuc', element: page(<CardPaymentOnly><PaymentResultPage /></CardPaymentOnly>) },
      { path: '/odemelerim', element: page(<PaymentsPage />) },
      { path: '/havale-bildirimi', element: page(<TransferNoticePage />) },
      { path: '/duyurular', element: page(<AnnouncementsPage />) },
      { path: '/bildirimler', element: page(<NotificationsPage />) },
      { path: '/taleplerim', element: page(<RequestsPage />) },
      { path: '/taleplerim/yeni', element: page(<RequestCreatePage />) },
      { path: '/taleplerim/:id', element: page(<RequestDetailPage />) },
      { path: '/profil', element: page(<ProfilePage />) },
    ],
  },
  {
    path: '/yonetim',
    element: (
      <RequireRole role="admin">
        {page(<AdminLayout />)}
      </RequireRole>
    ),
    children: [
      { index: true, element: page(<AdminDashboardPage />) },
      { path: 'siteler', element: page(<SitesPage />) },
      { path: 'siteler/:siteId', element: page(<SiteDetailPage />) },
      { path: 'siteler/:siteId/bloklar/:blockId', element: page(<BlockDetailPage />) },
      { path: 'daireler', element: page(<UnitsPage />) },
      { path: 'sakinler', element: page(<ResidentsPage />) },
      { path: 'yoneticiler', element: page(<AdminsPage />) },
      { path: 'staff', element: page(<StaffPage />) },
      { path: 'staff/:staffId/payroll', element: page(<StaffPayrollPage />) },
      { path: 'gecikme-tazminati', element: page(<LateFeesPage />) },
      { path: 'borclandirma', element: page(<BorclandirmaPage />) },
      { path: 'tahsilatlar', element: page(<AdminPaymentsPage />) },
      { path: 'havale-onaylari', element: page(<TransferApprovalsPage />) },
      { path: 'duyurular', element: page(<AdminAnnouncementsPage />) },
      { path: 'bildirimler', element: page(<NotificationsPage />) },
      { path: 'talepler', element: page(<AdminRequestsPage />) },
      { path: 'talepler/:id', element: page(<AdminRequestDetailPage />) },
      { path: 'teklif-talepleri', element: page(<QuoteRequestsPage />) },
      { path: 'mesajlar', element: page(<ContactMessagesPage />) },
      { path: 'raporlar', element: page(<ReportsPage />) },
      { path: 'islem-gecmisi', element: page(<AuditPage />) },
      { path: 'ayarlar', element: page(<SettingsPage />) },
      { path: 'profil', element: page(<ProfilePage />) },
    ],
  },
  { path: '*', element: <NotFound /> },
]
