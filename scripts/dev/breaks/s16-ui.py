# Breaks of the customer-copy switches (card payment off, own address) and the company owner screens and function rules
AUTH, T_AUTH = 'src/lib/auth.ts', 'src/lib/auth.test.ts'
SITES, T_SITES = 'src/features/admin/SitesPage.tsx', 'src/features/admin/SitesPage.test.tsx'
DIALOG, NOSITE = 'src/features/admin/components/SiteDialog.tsx', 'src/features/admin/components/NoSite.tsx'
ADMINS, T_ADMINS = 'src/features/admin/AdminsPage.tsx', 'src/features/admin/AdminsPage.test.tsx'
AAPI, T_AAPI = 'src/features/admins/api.ts', 'src/features/admins/api.test.ts'
LG, T_LG = 'supabase/functions/invite-resident/logic.ts', 'supabase/functions/invite-resident/logic.test.ts'
EM, T_EM = 'supabase/functions/send-emails/logic.ts', 'supabase/functions/send-emails/logic.test.ts'
T_OFF = 'src/app/cardPaymentOff.test.tsx'
BREAKS = [
 # ---- signing in
 ('A01', 'an owner with no site gets no admin panel', AUTH, " || owned.data.length > 0) roles.push('admin')", ") roles.push('admin')", T_AUTH),
 ('A02', 'a failed read of the ownership is ignored', AUTH, "  if (owned.error) throw owned.error\n", "", T_AUTH),
 # ---- the first site
 ('S01', 'an owner is told to ask somebody else', NOSITE, "if (owned.data.length === 0) {", "if (owned.data.length >= 0) {", T_SITES),
 ('S02', 'the list is not read again after adding the first site', NOSITE, "onSaved={async () => void (await refresh())}", "onSaved={async () => undefined}", T_SITES),
 ('S03', 'the chosen company is ignored', DIALOG, "id = await createSite(companyId, toInput(values))", "id = await createSite(companies[0].id, toInput(values))", T_SITES),
 ('S04', 'empty texts are sent as empty strings', DIALOG, "address: v.address || null", "address: v.address", T_SITES),
 ('S05', 'editing adds a new site', DIALOG, "      if (site) {\n        await updateSite(site.id, toInput(values))", "      if (!site) {\n        await updateSite('x', toInput(values))", T_SITES),
 ('S06', 'a site without a name is accepted', 'src/features/admin/lib/schemas.ts', ".min(1, 'Sitenin adını yazın.')", "", T_SITES),
 ('S07', 'everybody gets "Site ekle" on the list', SITES, "{companies.length > 0 && sites.length > 0 && (", "{sites.length > 0 && (", T_SITES),
 ('S08', 'a new site does not become the working site', SITES, "if (editing === 'new') selectSite(siteId)", "if (editing !== 'new') selectSite(siteId)", T_SITES),
 ('S09', 'the place of a site is not shown', SITES, "{place(s) || '—'}", "{'—'}", T_SITES),
 # ---- the admins list
 ('O01', 'the owner gets a remove button', ADMINS, "{a.isOwner ? (", "{false ? (", T_ADMINS),
 ('O02', 'the owner is not marked', ADMINS, "{a.isOwner && <Badge variant=\"secondary\">Şirket yöneticisi</Badge>}", "", T_ADMINS),
 ('O03', 'the owner flag is not read', AAPI, "isOwner: row.is_owner,", "isOwner: false,", T_AAPI),
 # ---- the invite function rules
 ('F01', 'an owner can get a resident link', LG, "export function decideLink(subject: LinkSubject): LinkDecision {\n  if (subject.isCaller) return { allowed: false, reason: 'self' }\n  if (subject.isCompanyOwner) return { allowed: false, reason: 'owner' }\n", "export function decideLink(subject: LinkSubject): LinkDecision {\n  if (subject.isCaller) return { allowed: false, reason: 'self' }\n", T_LG),
 ('F02', 'an owner can get an admin link', LG, "export function decideAdminLink(subject: AdminLinkSubject): AdminLinkDecision {\n  if (subject.isCaller) return { allowed: false, reason: 'self' }\n  if (subject.isCompanyOwner) return { allowed: false, reason: 'owner' }\n", "export function decideAdminLink(subject: AdminLinkSubject): AdminLinkDecision {\n  if (subject.isCaller) return { allowed: false, reason: 'self' }\n", T_LG),
 ('F03', 'the project address is ignored', LG, "const url = new URL(SITE_URL_SHAPE.test(value) ? value : DEFAULT_SITE_URL)", "const url = new URL(DEFAULT_SITE_URL)", T_LG),
 ('F04', 'any text is taken as the address', LG, "const url = new URL(SITE_URL_SHAPE.test(value) ? value : DEFAULT_SITE_URL)", "const url = new URL(value || DEFAULT_SITE_URL)", T_LG),
 ('F05', 'an origin that only starts like ours is allowed', LG, "return origin !== null && (origin === siteTarget(siteUrl).origin || origin === DEV_ORIGIN)", "return origin !== null && (origin.startsWith(siteTarget(siteUrl).origin) || origin === DEV_ORIGIN)", T_LG),
 ('F06', 'invite links lose the path', LG, "`${origin}${siteTarget(siteUrl).path}?flow=invite`", "`${origin}/?flow=invite`", T_LG),
 ('F07', 'the e-mail function ignores the project address', EM, "origin === new URL(normalizeSiteUrl(siteUrl)).origin", "origin === new URL(DEFAULT_SITE_URL).origin", T_EM),
 # ---- card payment off
 ('C01', 'the card pages stay open', 'src/features/resident/components/CardPaymentOnly.tsx', "if (!site.onlinePayment) return", "if (false) return", T_OFF),
 ('C02', 'the menu keeps "Ödeme Yap"', 'src/app/layouts/ResidentLayout.tsx', "...(onlinePayment ? [{ to: '/odeme', label: 'Ödeme Yap', icon: CreditCard }] : []),", "{ to: '/odeme', label: 'Ödeme Yap', icon: CreditCard },", T_OFF),
 ('C03', 'the phone tab keeps "Öde"', 'src/app/layouts/ResidentLayout.tsx', "onlinePayment ? { to: '/odeme', label: 'Öde', icon: CreditCard } : { to: '/havale-bildirimi', label: 'Havale', icon: Landmark },", "{ to: '/odeme', label: 'Öde', icon: CreditCard },", T_OFF),
 ('C04', 'the home card keeps "Hemen Öde"', 'src/features/resident/components/BalanceCard.tsx', "          {site.onlinePayment ? (\n            <>", "          {true ? (\n            <>", T_OFF),
 ('C05', 'the debts page keeps paying by card', 'src/features/resident/DebtsPage.tsx', "            {site.onlinePayment ? (", "            {true ? (", T_OFF),
 ('C06', 'the public home keeps "Aidat Öde"', 'src/features/public/Home.tsx', "    site.onlinePayment ? { to: '/odeme', label: 'Aidat Öde', icon: CreditCard } : { to: '/borclarim', label: 'Borcunu Gör', icon: Wallet },", "    { to: '/odeme', label: 'Aidat Öde', icon: CreditCard },", T_OFF),
 ('C07', 'the public home keeps "Online ödeme"', 'src/features/public/Home.tsx', "const chips = [site.onlinePayment ? 'Online ödeme' : 'Online borç takibi',", "const chips = ['Online ödeme',", T_OFF),
 ('C08', 'a service keeps promising card payment', 'src/features/public/services-data.ts', "site.onlinePayment ? 'Kartla ya da havale bildirimiyle ödeme' : 'Havale bildirimi ve dekontla onay'", "'Kartla ya da havale bildirimiyle ödeme'", T_OFF),
 ('C09', 'the questions page keeps card payment', 'src/features/public/legal/faq-data.ts', "    answer: site.onlinePayment\n", "    answer: true\n", T_OFF),
 ('C10', 'the footer shows an empty bank block', 'src/app/layouts/PublicLayout.tsx', "{site.bankAccounts.length > 0 && (", "{true && (", T_OFF),
 ('C11', 'the distance sales text keeps the card', 'src/features/public/legal/DistanceSales.tsx', "{site.onlinePayment ? 'Ödeme, kredi", "{true ? 'Ödeme, kredi", T_OFF),
 ('C12', 'the expense claim returns', 'src/features/public/services-data.ts', "text: 'Borç ve tahsilat raporları her an elinizin altında.',", "text: 'Gelir, gider ve kasa raporları her an elinizin altında.',", T_OFF),
]
