# Site Yönetim Portalı (aen-bina-yon)

A building / site management portal: a public website, a resident panel (**Sakin Paneli**) and an
admin panel (**Yönetim Paneli**) in one React app. All UI text is Turkish.

- Live (GitHub Pages): https://imndllnuri.github.io/aen-bina-yon/
- Backend: Supabase (Postgres, Auth, Storage, Row Level Security) — **not connected yet**
- Plan: "Site Yönetim Portalı — Full Project Plan" (20 sections; build guide is section 15)

## Stack

React 19 · TypeScript · Vite · Tailwind CSS v4 · shadcn/ui (Radix) · Lucide icons ·
React Router (hash mode) · TanStack Query · React Hook Form + Zod · Supabase · Vitest.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173/aen-bina-yon/
```

Before every push:

```bash
npm run lint && npm run test && npm run build
npm run preview    # http://localhost:4173/aen-bina-yon/
```

The public site works without a backend. For login and data, copy `.env.example` to
`.env.local` and fill in the Supabase values.

## Database (Supabase)

The database is described by SQL files in `supabase/migrations/` (the database can be rebuilt from
Git). Supabase CLI **v3** is used through `npx supabase`. Note: in v3, `db push` and `gen types`
use the **local** database unless you add `--remote`.

| File | What |
|---|---|
| `supabase/migrations/0001_core.sql` | companies, sites, blocks, units, profiles, site_members, unit_residents, quote_requests, helper functions, RLS |
| `supabase/migrations/0002_residents.sql` | `accept_kvkk()`, `set_profile_active()`, guard against archiving occupied units, "end date = day moved out" |
| `supabase/migrations/0003_charges.sql` | charge types, monthly plans, charge batches, charges, the split function and the charge RPCs (see "Charges" below) |
| `supabase/migrations/0004_resident_charges.sql` | residents read their own charges: the visibility rule, `charge_status` and `unit_balances` views (see "Resident panel" below) |
| `supabase/migrations/0005_payments.sql` | payments, allocations, receipt numbers, the mock checkout functions, `get_receipt`, `void_payment`, real paid amounts in the views, guards for paid lines (see "Payments" below) |
| `supabase/migrations/0006_transfers.sql` | havale notices, the private `dekontlar` bucket, manual payments, the allocation engine, bank accounts, one visibility rule for "who may pay which line" (see "Havale notices and manual payments" below) |
| `supabase/migrations/0007_announcements.sql` | announcements (plain text), who-gets-it targets, recipients, read receipts, the bell (`notifications`) and the triggers that ring it (see "Announcements and the bell" below) |
| `supabase/migrations/0008_requests.sql` | requests, the timeline, comments (with internal notes), photos, the private `talep-fotolari` bucket and seven checked functions (see "Requests" below) |
| `supabase/migrations/0009_admin_tools.sql` | the audit log (`audit_log`, one trigger on twelve tables), dashboard and report functions, charge-type and settings functions, quote-request status (see "Dashboard, reports, settings and audit log" below) |
| `supabase/migrations/0010_profile.sql` | the Profil page: a shape check on `profiles.notify_prefs` and `save_my_notification_prefs()` (only the person changes their own e-mail choices; see "Profil page" below) |
| `supabase/migrations/0011_contact_messages.sql` | the public contact form: `contact_messages` (visitors insert four columns only; admins read, answer and delete; see "Public pages" below) |
| `supabase/migrations/0012_admins.sql` | managing admins: `site_members` can no longer be written from the browser; `list_site_admins`, `add_site_admin`, `remove_site_admin`; the audit log names the person of an admin change (see "Yöneticiler" below) |
| `supabase/migrations/0013_late_fees.sql` | the late-fee engine: two columns on `charges`, the formula `private.late_fee_amount`, `preview_late_fees` (writes nothing), `apply_late_fees`, guards on debts that have fee lines, a clearer bell text (see "Gecikme tazminatı" below) |
| `supabase/migrations/0014_email.sql` | e-mail notifications: the private queue `email_outbox`, the trigger that queues one e-mail per bell message (money and announcements), the checks made again at send time, `email_claim_batch` / `email_finish` / `email_check_token` (service role only), the pg_cron timer, `save_email_settings` and `get_email_status` (see "E-posta bildirimleri" below) |
| `supabase/migrations/0015_company_owners.sql` | the company owner: `company_owners`, owners are admins of every site, only an owner adds a site, owners are protected from site admins (see "Company owner and sites" below) |
| `supabase/migrations/0016_unit_owner_contacts.sql` | the flat owner of a tenant: `unit_owner_contacts` (one contact record per flat: name, address, phone and/or e-mail; not an account). Only the admins of the site can read or change it; residents, the tenant too, see nothing |
| `supabase/migrations/0017_stores_national_ids.sql` | stores and national IDs: `unit_businesses` (the business of a store or office unit: names, legal form, tax office and number, MERSIS, licence, contact, notes), `person_national_ids` (a resident's TC Kimlik No), `unit_owner_contacts.national_id`, the check `private.valid_national_id`, and the audit log keeps only the last two digits of a national ID. Admins only; residents see none of it |
| `supabase/migrations/0018_phone_verification_staff.sql` | phone verification (a **mock** SMS code: `request_phone_code` returns the code, `verify_phone_code` checks it and marks `profiles.phone_verified_at`; a new number clears the mark) and staff: `staff_members` (company staff, records only, no account yet) and `staff_assignments` (site + role, one or more per person). Admins only (see "Staff and phone verification" below) |
| `supabase/migrations/0019_site_details_contracts.sql` | building facts on `sites` (neighbourhood, street, building number, postal code, floors, year built) and `site_contracts`: the management contract of each site (start and end date, optional monthly fee and notes; one per site). Contracts are admins only; residents read only the address facts of their own building |
| `supabase/migrations/0020_staff_payroll.sql` | staff payroll (bordro): `staff_payrolls`, one row per staff member, site and month; amounts typed in from the accountant, `net_pay` calculated by the database; only the admins of that site see it; staff and sites with payrolls cannot be deleted (see "Staff and phone verification" below) |
| `supabase/migrations/0021_payroll_rates.sql` | payroll rates: each deduction and employer share can have a rate in percent; when set, the database calculates the amount (base = gross + additions; income tax on base minus SGK and unemployment shares), rounded to kuruş. No rate is in code: the company sets them |
| `supabase/migrations/0022_performance.sql` | speed: the charges and payments read rules check the admin's units once per query (`private.my_admin_unit_ids`), not per row; `charge_status` partitions its running balance by site, block and unit so a site filter runs first (same numbers, `security_invoker` kept); index on `charges.charge_type_id`. Measured on 18 000 charges / 15 000 payments: payments 436 -> 45 ms, charges 544 -> 68 ms, charge status 915 -> 159 ms |
| `supabase/migrations/0023_report_unit_filter.sql` | reports for chosen blocks / flats: `report_collections`, `report_collections_summary` and `report_monthly` take an optional `p_units uuid[]` (null = the whole site, as before); `report_collections` also returns unit_id, block_name and door_no |
| `supabase/migrations/0024_reminders.sql` | reminders on the bell (and by e-mail): `payment_due` (3 days before, once per charge), `payment_overdue` (weekly), `admin_overdue` (weekly per site), `contract_ending` (30 days before) from the daily `private.run_reminders()` (pg_cron 09:00 Istanbul); `send_payment_reminders(site, units, dry_run)` for the admin's button (at most once per unit and day). Amounts are per person (`profile_sees_charge`); `email_source_ok` knows the new keys, so an e-mail is dropped once the debt is paid |
| `supabase/migrations/0025_second_step.sql` | two-step login for admins: a person who switched it on is an admin only with a login that had the code too (`private.second_step_ok()` inside the five functions that decide who is an admin); `my_second_step()` tells the pages (see "Two-step login" below) |
| `supabase/functions/invite-resident/` | Edge Function: an admin invites a resident and gets a one-time link (see below) |
| `supabase/seed.sql` | Demo site: 2 blocks, 16 units (local `db reset` only) |
| `supabase/tests/database/` | pgTAP tests: who can see and change what (RLS) |
| `supabase/templates/` | Invite and password-reset e-mails (Turkish) |
| `supabase/config.toml` | Auth settings. **Production values**: signups off, Pages URL |

Work on a local copy (needs Docker, no login needed):

```bash
npx supabase start --exclude studio,logflare,vector,edge-runtime,imgproxy,mailpit,realtime,supavisor,postgres-meta
npx supabase db reset      # apply all migrations + seed.sql
npx supabase test db       # run the pgTAP tests
npm run test:functions     # call the real invite function with real logins (needs the stack running)
npx supabase stop
```

Send it to the hosted project (needs `npx supabase login` once, then `link`):

```bash
npx supabase link --project-ref <ref>
npx supabase config diff                     # READ this first: it shows what would change online
npx supabase db push --remote --dry-run      # then without --dry-run
npx supabase functions deploy invite-resident
npx supabase gen types --remote > src/lib/database.types.ts
```

Rules for new migrations: enable RLS in the same file, write explicit `grant` lines, put helper
functions in the `private` schema, and add a test.

`config.toml` only declares the settings this project manages (login URLs, signups off, minimum
password). Everything else is commented out on purpose: `config push` leaves undeclared settings
alone, but the generated local defaults would turn hosted MFA and e-mail protections **off**.

### Hosted project status

- Project `aen-bina-yonetimi` (ref `dogcevoorjlgbmykaqdy`, region eu-west-2). Signups are **off**
  (invite-only). Migrations `0001` to `0025` and the demo data are applied (the audit log starts empty on the day 0009 was applied), and the
  `invite-resident` function is deployed.
- The first admin is made by hand: create a user in the dashboard (Authentication → Users → Add
  user), then run this in the SQL Editor (demo site id from `seed.sql`):
  ```sql
  insert into public.site_members (profile_id, site_id, role)
  values ('<user-uuid>', '00000000-0000-0000-0000-000000000010', 'admin');
  ```

### Units, residents and invites (slice 3)

Admin pages: `/#/yonetim/daireler` (blocks, units, bulk generator "A Blok, 10 kat, katta 4 daire")
and `/#/yonetim/sakinler` (residents, invites, status, moved out, deactivate).

- **Invites without e-mail.** An admin adds a resident and the server function returns a one-time
  link to copy or send by WhatsApp. Reason: the free Supabase e-mail service only sends to your
  own organization members. When a custom SMTP service exists, the link can also be e-mailed.
- **Who may get a link.** The function runs with the secret key (it bypasses Row Level Security),
  so it checks everything itself (`supabase/functions/invite-resident/logic.ts`, 38 unit tests, and
  `npm run test:functions` with 33 checks against the real function). A link is only ever returned
  for a plain resident who has **not finished the invite page**. People who finished (or are admins,
  staff, deactivated, or yourself) never get one: a link is a way to sign in as that person.
- **"Davet bekliyor" / "Aktif".** The invite page records the KVKK consent as its last step
  (`accept_kvkk()`), so "consent recorded" means "invite page finished".
- **Residency dates.** `end_date` is the day the person **moved out**: from that day on they no
  longer live there. "Taşındı" with today's date therefore takes effect immediately.
- **Deactivated people** keep their history but see nothing. Open tabs notice this when the person
  comes back to the tab (the account is re-checked on focus).
- **Which site am I in?** `/#/yonetim/siteler` lists the blocks of each site; a click opens the site's own page
  (`SiteDetailPage`: figures, blocks with owners and tenants, a link to every page). Each block has a page too (`BlockDetailPage`, `/siteler/<site>/bloklar/<block>`): its debts, flats and actions.
  Links made with `siteLink()` carry
  `?site=<id>` (and `&blok=<id>`), so they open the right site in a new tab too. Pages with a site picker show the site name.
  Borçlandırma has the same "Tüm siteler" for the debts of a person or flat.
  Daireler also has "Tüm siteler" (`?site=all`): only a search bar; it finds flats in every site by person, site, block and door.
- **Phones.** A wide table with the class `phone-cards` becomes one card per row below 640 px; every cell except the first needs
  `data-label` (the column name). Reports stay tables (they are made for paper and Excel) and scroll inside their box.
- **Sakinler is a search, not a list.** Nothing is listed until the admin writes a name / e-mail / phone or
  chooses a block or a flat number; it looks in every site of the admin or in one, and shows 50 records at a time.
  The database does the search (`searchResidents`, `lib/resident-search.ts`; "yildiz" finds "Yıldız"), so the total
  number of flats over all sites does not matter.

### Charges: Borçlandırma (slice 4)

Admin page: `/#/yonetim/borclandirma` with three tabs: **Borçlar** (the lines, with filters, totals,
edit, cancel), **Toplu işlemler** (every bulk or single operation: undo, delete a fresh mistake) and
**Aylık planlar** ("Bu ayı oluştur"). Buttons: **Toplu borçlandır** (4-step wizard with a preview)
and **Tek borç ekle**.

- **The database does all the money maths.** The browser sends "how much" and "how to split";
  `private.split_charge()` splits it. The preview and the real creation call the **same** function,
  so what the admin sees is what is saved, to the kuruş. Amounts travel as whole kuruş (no floats).
- **Split methods:** `per_unit` (every unit pays the amount), `equal`, `land_share` (arsa payı) and
  `gross_m2` (the amount is a total to share). Rounding is largest remainder: 10.000 TL by arsa payı
  over 16 units leaves 8 kuruş, which go to the 8 units with the biggest remainder, so the lines
  always add up to the total. Ties go in block / door order (2 before 10).
- **Nobody writes charges directly.** `charges`, `charge_batches` and `recurring_plans` have no insert
  or delete grant. Admins call functions that check who is calling: `preview_charge_batch`,
  `create_charge_batch`, `void_charge`, `void_charge_batch`, `delete_charge_batch` (only in the first
  15 minutes), `save_recurring_plan`, `set_recurring_plan_active`, `generate_recurring_batch`.
  Only amount, due date, description and tenant visibility can be edited, and a cancelled line is frozen.
- **Finding a person's debts.** Each line shows who lives in the flat now (owner and tenant), also for older months. "Kişi ya da
  daire ara" finds flats by name, e-mail or "A Blok 12"; the database then gives every line of those flats (`matchingUnitIds`).
- **No double charge.** Each confirm screen sends a request id; the same id returns the same batch.
  The id changes when anything in the request changes. "Bu ayı oluştur" twice for the same plan and
  month is refused (unique index). "This month" is the Istanbul month.
- **Aidat increase rule (KMK m. 37).** Editing a plan so that the amount **per unit** rises by more than
  the YDO (default 25,49 %, `companies.settings.ydo_rate`) needs a kurul karar number and date. Exactly at
  the limit is allowed. Changing the split method cannot get around it.
- **Not yet (on purpose):** residents cannot see charges (slice 5, with owner / tenant rules), payments
  and "Ödendi / Kısmi" status (slice 6), notifications (slice 8), audit log (slice 10), **automatic late
  fees** (they need payment data; `Gecikme Tazminatı` exists only as a charge type). When payments
  arrive, slice 6 must also stop amount edits, voiding and archiving for lines that have payments
  (marked in the SQL comments).

### Resident panel (slice 5)

Resident pages: `/#/panel` (Ana Sayfa: total debt, overdue part, next due date, next 3 charges) and
`/#/borclarim` (tabs Ödenmemiş / Gelecek / Ödenmiş / Tümü, and the **Ekstre** statement with
opening balance, running balance and closing balance; "Yazdır / PDF" uses the browser print dialog).

- **The visibility rule lives in one place:** `private.resident_sees_charge()` (migration 0004).
  A resident sees lines only for a **current** residency of an **active** account (`end_date` is the
  day they moved out). Cancelled lines are hidden.
  - An **owner** sees every line of the unit.
  - A **tenant** sees only lines marked "kiracıya yansıt" **and** whose due date is on or after the
    tenant's own start date. So a new tenant never sees the previous tenant's lines.
  - Someone who moved out, or has not moved in yet, sees nothing.
- **Consequence for admins:** the start date ("Taşınma tarihi") must be the real move-in date. If an
  existing tenant is entered with today's date, their older lines stay hidden. The date can be
  corrected later in Sakinler -> Bilgileri düzenle.
- **The browser never decides visibility.** Lists, the balance and the running balance all come from
  the database (`charge_status`, `unit_balances` are `security_invoker` views, so RLS applies). The
  `tenant_visible` flag is not even in the view: residents are never shown it.
- **Sign-out clears the data cache** and resident cache keys contain the person's id, so two people on one
  computer (or an owner and a tenant of one unit) never see each other's cached data.
- **Not yet (honest "coming soon" states, no dead buttons):** online payment ("Hemen Öde"), "Ödenmiş"
  lines and "Son ödemeler" (slice 6), announcements (slice 8), requests (slice 9). Slice 6 must replace
  the two views (`paid_amount` is 0 now) and extend the guards listed in `0003_charges.sql`.

### Payments and receipts (slice 6)

Resident pages: **Borçlarım** (tick lines, "Seçilenleri Öde"), `/#/odeme` (summary from the database,
installments, agreement), `/#/odeme/3d` (a FAKE bank screen with "Onayla" and "Başarısız Simüle Et"),
`/#/odeme/sonuc` (receipt number, "Makbuzu İndir (PDF)") and **Ödemelerim**. Admin page:
**Tahsilatlar** (all payments, receipts, cancel a payment with a reason).

- **The database computes every amount.** `quote_payment()` returns the lines, the fee and the total;
  `pay_charges_mock()` is given the total the person saw and refuses (`quote_outdated`) if anything changed.
  It locks the lines, then re-checks: the caller must be a current, active resident who may SEE every line
  (the visibility rule of slice 5, so a tenant who guesses the id of a hidden line is refused), lines must be
  in one unit, not cancelled and not already paid. Admins cannot use it.
- **No double payment.** A request id per checkout returns the same payment for a double click or a retry.
- **Receipts.** Numbers look like `MKB-2026-000123` (a sequence, Istanbul year, never reused, even after a
  cancel). `get_receipt()` reads a stored snapshot (payer name, unit label) after an access check. The PDF is
  built in the browser (the library and the Noto Sans font are loaded only when somebody asks for a PDF),
  and a TEST notice is printed on every mock receipt. Check: `pdftotext` and `pdffonts` on a downloaded receipt.
- **A paid line is part of the books.** Its amount and due date cannot change, it cannot be cancelled, and its
  operation cannot be undone or deleted. An admin cancels the PAYMENT first (Tahsilatlar): the receipt stays,
  marked "İPTAL EDİLDİ", and the lines are unpaid again.
- **Who sees payments.** Admins of the site; the payer; the owners of the unit. A tenant never sees what the
  owner paid, but sees the line as paid (paid amounts come from a helper, residents never read allocations).
- **Fee.** 0 by default ("yönetim öder"). The database supports `{"payment": {"commission_payer": "resident",
  "fee_pct": {"3": 2.5}}}` in `companies.settings` (the Ayarlar page will edit it). Allocations add up to the
  amount WITHOUT the fee.
- **SAFETY SWITCH: the mock only works for companies with `{"payment_mode": "mock"}` in their settings**
  (the demo company has it). A resident can mark their own debt "paid" with the mock without any money moving,
  so **before real residents and real money exist, switch it off:**
  `update public.companies set settings = settings - 'payment_mode';` and add the real provider (iyzico).
- **Not yet:** refunds, overpayment credit (alacak), pending / failed payment statuses, late fees (all need
  the real provider), notifications (slice 8). Mock payments on the hosted project are permanent unless an
  admin cancels them in Tahsilatlar. (Manual entry, havale notices and partial payments: slice 7, below.)

### Havale notices and manual payments (slice 7)

The two offline channels of the plan. Resident page **Havale Bildir** (`/#/havale-bildirimi`): the IBAN cards
with a copy button, a form (amount, date on the slip, name on the slip, note, the dekont file) and the list of
the person's notices with their state. Admin pages: **Havale Onayları** (the queue, the dekont next to the
facts, approve / reject, and the bank accounts residents see) and, in **Tahsilatlar**, **"Elle ödeme gir"**
(cash, office card machine, or a bank transfer typed in by hand).

- **A notice is not a payment.** The resident sends a notice; nothing is paid until an admin approves it.
  Approve makes the payment, its allocations and the receipt in ONE transaction (`approve_transfer_notice`).
  Reject needs a reason (3 to 300 characters) that the resident reads. A resident can withdraw a waiting
  notice. Nobody writes `transfer_notices` directly: only `submit_ / cancel_ / approve_ / reject_transfer_notice`.
- **The dekont is private.** Bucket `dekontlar`: private, 5 MB, PDF / JPG / PNG only, one folder per unit
  (`<unit id>/<uuid>.<pdf|jpg|png>`). A resident can upload only into the folder of a unit they live in today;
  the uploader and the admins of the site can read; nobody can change or delete from the browser. `submit_`
  checks that the file exists, was uploaded by the same person and sits in the notice's unit folder, and that one
  file belongs to one notice. The admin opens the file through a 5 minute signed link. The browser also checks
  the first bytes of the file ("magic bytes"), so a program called `dekont.pdf` is refused before the upload.
- **How money is spread (the allocation rule).** Oldest due date first, in integer kuruş; the last line may be
  paid in part ("Kısmi"). The admin may pick the lines instead; the money then goes over the picked lines in the
  same order. The preview (`preview_allocation`) and the real payment use the same function.
- **A payer may only close lines the payer can SEE.** The visibility rule of slice 5 now lives in
  `private.profile_sees_charge(person, ...)` and `resident_sees_charge` just asks it for the logged-in user. So
  a tenant's havale is never spread over an owner-only line (e.g. Demirbaş), and the tenant's receipt never lists
  one. With "somebody else" as payer (no profile), every line of the unit may be closed.
- **No overpayment.** An amount bigger than what is open is refused (`amount_exceeds_debt`): there is no credit
  (alacak) yet. The admin rejects such a notice with a reason. Refunds are not built either.
- **Dates.** `paid_at` is the MONEY date (the date on the slip, or the day the cash arrived; noon Istanbul time
  for an earlier day, the real time for today). The receipt number takes its year from the day it is ISSUED.
  `payments.created_at` says when it was typed in. `payments.note` is printed on the receipt.
- **Bank accounts** live in `companies.settings.bank_accounts` (at most 5; the IBAN is checked with the
  ISO 7064 rule and stored without spaces) and are saved only by `save_bank_accounts`. **`companies.settings` can
  no longer be written from the browser at all** (it holds the payment safety switch).
- **Choosing the payer in "Elle ödeme gir":** search a person by name in every site (one click fills in site,
  block, flat and payer), or choose site, block and flat. The people of the flat are asked for that flat only.
- **These two channels do not need `payment_mode`.** They record money that really arrived. Only the fake card
  checkout needs the safety switch.
- **A cancelled havale payment:** the notice stays "approved" in the database, and the screens show "Ödeme
  iptal edildi" (the lines are unpaid again).
- **Idempotent.** A request id per form visit: a double click or a retry returns the same notice / payment.
- **Left for slice 8 (notifications):** "new notice" for admins, "approved / rejected" for the resident. Until
  then the resident reads the state and the reject reason on Havale Bildir and Ödemelerim. Left for slice 10:
  the audit log entries, a settings screen for bank accounts, deleting old files of rejected notices.

### Announcements and the bell (slice 8)

Resident pages: **Duyurular** (`/#/duyurular`: current and archive tabs, type chips, unread in bold with a dot, open = read),
**Bildirimler** (`/#/bildirimler`: the bell feed with "mark all read" and delete) and a **bell** in the header of every page (admin
too: `/#/yonetim/bildirimler`), with the unread number. The home page shows the latest announcements. Admin page: **Duyurular**
(`/#/yonetim/duyurular`): write, schedule, publish, take back, delete, read report, "Okumayanlara tekrar gönder".

- **Who gets an announcement = a scope and an audience.** Scope: whole site, some blocks, some units, or named persons. Audience:
  everybody, owners only, tenants only, or "borçlular". Only current, active residents are picked (not people who moved out,
  not deactivated accounts). The admin sees the recipient count BEFORE publishing (the preview and publish use one resolver,
  `private.audience`).
- **"Borçlu" means the person sees an open line.** The visibility rule of slice 5 decides, so a tenant is never picked because
  of an owner-only line.
- **The recipients are fixed when it is published** (`announcement_recipients`). The same rows decide who may read it, who is
  notified and who is in the read report, so the counts always match. Publishing again only adds people who joined the target
  meanwhile; nobody is notified twice.
- **A resident reads only what was sent to them,** once it is published and started, and only while they still live on the
  site. Residents can never read the target (it can list other people), the author, the counters or the recipient list: column
  grants, no policy at all on the recipients table. Nobody writes announcements, reads or notifications from the browser.
- **Plain text only.** No rich text, so nothing is ever read as HTML and no address becomes a link by itself.
- **Scheduling.** A start time in the future: the announcement and its notifications exist at once, but residents see them only
  from that time (`visible_at`); no scheduler is needed. After the end time it moves to the resident's archive.
- **Notifications are written only by the database.** Triggers: a new charge (the people who may see the line), a payment (the
  payer and the owners; a tenant is never told about an owner's payment), a cancelled payment ("payment received" stays, a "payment
  cancelled" is added), a new havale notice (the admins of that site), havale approved or rejected (the sender, one notification).
  Unread notifications that stop being true are removed: a cancelled charge, a deleted charge batch, a finished havale notice,
  an unpublished or deleted announcement.
- **A notification can never make money fail.** Texts are cut to length, links are fixed internal paths (the table refuses
  anything else, and the browser checks again before it navigates), duplicates are ignored, and every write is wrapped: an error
  is only a WARNING in the log. A test makes every notification insert fail on purpose and checks that a charge and a payment
  still work.
- **No backfill.** The charges and payments that existed before this migration created no notifications.
- **Not built (named on purpose):** rich text, attachments, templates, e-mail / SMS / push, reminders ("3 days left", "overdue":
  they need a scheduler), Realtime (the bell asks again every minute and when the window gets focus), notification preferences
  (Profilim), cleaning up old notifications. (Request events were added in slice 9.)

### Requests: Talepler (slice 9)

Resident pages: **Taleplerim** (`/#/taleplerim`: "Devam edenler" and "Tamamlananlar"), **Yeni talep** (`/#/taleplerim/yeni`: category,
title, text, priority, place, up to 3 photos) and one page per request (`/#/taleplerim/<id>`: the five steps with the history, the
comment thread, edit and cancel while "Açık", a 1-5 rating after "Çözüldü"). The home page has a "Taleplerim" card with "Arıza bildir".
Admin page: **Talepler** (`/#/yonetim/talepler`: list or board, filters, an "is it late?" badge, "Telefonla talep aç") and one page per
request (`/#/yonetim/talepler/<id>`: status, category and priority, comments and **internal notes**, the history with names).

- **Who sees a request:** the person it belongs to (`requester_id`) while they still live in the unit, and the admins of the site.
  Other people of the same unit do **not** see it ("Taleplerim" = my requests). An admin can open a request for a resident (a phone
  call): then `created_by` is the admin and `requester_id` is the resident, who is told about it.
- **Nobody writes the tables from the browser.** Seven checked functions: `create_request`, `update_request`, `cancel_request`
  (resident), `set_request_status`, `set_request_triage` (admin), `add_request_comment` (both), `rate_request` (resident). Each one
  checks the caller inside and answers with a short code that the app turns into Turkish.
- **The steps:** Açık → İnceleniyor → İşlemde → Çözüldü → Kapandı (`iptal` is a side road: only the resident cancels, only while
  "Açık"). An admin can move to any step; moving a solved request back to an open step is a "reopen" (the time of the solution and the
  rating belong to the old solution and are cleared). The **timeline is written by a trigger**, so it can never differ from the real
  status.
- **Internal notes stay inside** (`request_comments.is_internal`): the read policy hides them from the requester, a resident cannot ask
  for one (refused), an internal note never creates a notification, and the browser never asks for them in the resident view. Each of
  these four ways is tested, and has a deliberate-break test.
- **Photos** go into the private bucket `talep-fotolari` (`<unit id>/<uuid>.jpg|png|webp`, 5 MB, no delete or update policy). The
  browser **shrinks every photo to at most 1600 px and re-draws it as a JPEG**, which also removes the hidden place data (GPS in the
  EXIF block) a phone writes into a photo. If a picture cannot be re-drawn it is **not** sent. The database checks that each path exists
  in the bucket, was uploaded by the caller, is in the folder of that unit, and is not used by another request. Photos open through
  5-minute signed links; a resident can read a photo that an admin uploaded for them (the read policy goes through the request).
- **Notifications** (written only by triggers, never able to make a request fail): a new request -> the admins (not the one who typed
  it); a status change or a public answer of an admin -> the person the request belongs to; a comment of the resident -> the admins. One
  notification per EVENT (the timeline row or the comment), so a second status change is never swallowed by the first. A cancelled
  request, or one that somebody handled, removes the admins' unread "new request".
- **Limits:** 10 open requests per unit, 3 photos, title 3-120, text 3-2000, comment 2000 characters. Plain text everywhere.
- **"Late" badge:** computed in the browser from the age and the priority (urgent 1 day, high 3, normal 7, low 14). It is a default,
  not a promise; real SLA settings come with the Ayarlar screen (slice 10).
- **Not built (named on purpose):** assignee (needs the Görevli role of Faz 2), merging duplicates, request numbers, adding photos or
  comments with photos after the request exists, e-mail / SMS, cleaning up photos of cancelled requests, editing the category list
  (slice 10), a counter on the admin dashboard (slice 10). Photos can show people and the inside of a home: the KVKK text must cover them
  and say how long they are kept.

### Dashboard, reports, settings and audit log (slice 10)

Admin pages: **Genel Bakış** (`/#/yonetim`), **Raporlar** (`/#/yonetim/raporlar`), **Ayarlar** (`/#/yonetim/ayarlar`),
**İşlem Geçmişi** (`/#/yonetim/islem-gecmisi`) and **Teklif Talepleri** (`/#/yonetim/teklif-talepleri`).

- **Numbers come from the database, not from the browser.** Ten checked functions (`dashboard_kpis`, `report_monthly`, `report_debts`,
  `report_collections`, `report_collections_summary`, `report_residents`, `report_attendance`, `save_charge_type`, `delete_charge_type`,
  `save_company_settings`). Each one checks inside that the caller administers that site (or that company).
- **What the words mean** (also written on the screens):
  - *Tahakkuk* = lines that are not cancelled, in the month of their period (the month of the due date if there is no period).
  - *Tahsilat* = cash of **approved** payments, in the Istanbul month of the payment (the card fee is not counted).
  - *Oran* = what is paid so far of this month's lines ÷ this month's tahakkuk (empty when nothing was accrued).
  - *Aging* works on what is **left** of each line today: not due yet, 1-30, 31-60, 61-90, 90+ days late.
  - *Hazirun cetveli* = one row per unit, co-owners on one row, land share counted once, units without an owner are listed.
- **Excel files** are written in the browser by a small writer of our own (no extra library). Money is a real number with the ₺ look,
  dates are real dates, and text that looks like a formula (`=...`) stays text. "PDF" means the browser print dialog ("Yazdır / PDF").
  The files carry names, phones and e-mails: treat them as personal data.
- **Audit log** (`audit_log`): one trigger writes a row for every insert, update and delete on twelve tables (charges, batches, plans,
  charge types, payments, transfer notices, units, residents, announcements, requests, site members, companies). An update stores only
  the columns that changed. The trigger **fails closed**: if the log row cannot be written, the change is refused. Nobody can change or
  delete log rows, even the table owner (a trigger refuses). Site admins read their site's rows; company admins read company rows.
  There is **no clean-up job**: decide how long the log is kept (KVKK) before real residents join. Rows start from the day 0009 is applied.
- **Settings:** *in use now* = the YDO rate (warning on aidat increases), who pays the card fee and the fee percentages (they change
  what a resident pays at once), the due day (pre-filled in charge forms). *Saved only* = late-fee rate, method and grace days (there is
  no automatic late fee yet). The six default charge types can be switched off but never deleted; your own types can be deleted only
  if nothing uses them. The `payment_mode` safety switch is **not** changeable from the screen.
- **Not built (named on purpose):** admin invites, editing request categories, message templates, logo upload, automatic late fees,
  deleting old dekont and photo files, an allowed list for installments.

### Profil page (slice 11)

Pages: **Profil** for residents (`/#/profil`) and **Profilim** for admins (`/#/yonetim/profil`). On a phone both panels have a user button in the
header (the resident bottom bar has no room for it).

- **Kişisel bilgiler:** name and phone (the same rules as the admin's "Bilgileri düzenle" in Sakinler). The e-mail is the login address and is
  **read-only**: changing it needs a confirmation e-mail, which needs your own mail server (a later slice).
- **E-posta bildirimleri:** three choices (borç ve ödemeler, duyurular, taleplerim). They are **only stored for now**: nothing sends e-mail yet, and
  the page says so. A choice that was never made counts as ON. The bell inside the site is always on.
  - The choices are written by one checked function, `save_my_notification_prefs()`. The old column update was taken away: before 0010 a site admin
    could change a resident's choices through the API.
  - The database also checks the shape: only the three known keys, each `true` or `false`.
- **Şifre:** the person types the **current** password (checked by logging in with it), then the new one. After a change, the sessions on all
  **other** devices are closed. There is also a button to close them on request. A wrong current password says "Mevcut şifre hatalı."
  - For extra protection you can switch on "Secure password change" in the Supabase Auth settings (a hosted setting, not in this repo).
- **Hesabım:** role, the unit(s) or the sites, and the date the KVKK notice was accepted.
- **Not built (named on purpose):** changing the e-mail, deleting the account, a profile audit (the audit log does not list `profiles`), a photo.

### Helper scripts

| Path | What |
|---|---|
| `scripts/ops/fingerprint.py` | Compares the database **structure** of the local stack and the live project (12 categories, read-only on both sides) |
| `scripts/ops/live-check.py` | Safe checks of the live site and database as a **visitor** (public key only, nothing is written) |
| `scripts/dev/dev-local.sh` | Starts the dev server on port 5199 against the **local** stack |
| `scripts/dev/browser-s11.mjs` | Real-browser check of the Profil page against the local stack (keys are read from the local stack at run time) |
| `scripts/dev/break-db.py`, `break-ui.py` | The "break it on purpose" engines; the lists are in `scripts/dev/breaks/` |

### Public pages and the contact form (slice 12)

- **Legal and information pages** (footer links): **SSS** (`/#/sss`), **Çerez Politikası** (`/#/cerez-politikasi`), **Mesafeli Satış Sözleşmesi**
  (`/#/mesafeli-satis`), **KMK bilgi** (`/#/kat-mulkiyeti-kanunu`) and the **KVKK** text (`/#/kvkk`, now version `2026-11-taslak-3`).
  **All of them are DRAFTS** and say so on the page: a lawyer must review them before real residents join. Open facts are left as
  `[BRACKETS]` (tax number, retention period, delivery time).
  - The cookie text is true today: the site sets **no cookie at all**. It keeps the login and two small choices in the browser's own storage
    (checked in a real browser: zero cookies after visiting every public page).
  - The KMK page is a plain summary with a link to the official text on mevzuat.gov.tr. It is information, not legal advice.
  - When a legal text changes, change `KVKK_VERSION` (`src/config/kvkk.ts`): the version is stored with each person's consent.
- **Service pages:** every card of the Hizmetler grid opens `/#/hizmetler/<slug>` (the text lives in `src/features/public/services-data.ts`).
- **Contact form** (İletişim page) -> table `contact_messages` (migration 0011). Same safety model as the "Teklif Al" form: a visitor can only
  **insert** four columns (name, phone, e-mail, message), cannot read anything back, and cannot set the status. A hidden "honeypot" field catches
  simple bots. There is **no rate limit and no captcha yet**: expect some spam when the site is public.
- **İletişim Mesajları** (`/#/yonetim/mesajlar`, admin): list, status (Yeni / Okundu / Yanıtlandı), a private note, delete. The text of the
  visitor is shown as plain text and cannot be changed. Like the quote requests, every admin of every company sees the messages.
- **WhatsApp button:** a round button at the bottom right of every public page (not in the panels, hidden on paper). It uses `site.whatsapp`
  in `src/config/site.ts`, which is still a **placeholder number**: replace it with the real one.
- **Map link:** "Haritada aç" on the İletişim page is a plain link that searches the address. No map is embedded, so nothing is loaded from a
  map service until a person clicks.
- **Not built (named on purpose):** captcha or rate limit for the public forms, e-mail to the management when a message arrives (comes with the
  e-mail slice), replying from inside the portal.

### Yöneticiler: managing the admins (slice 13)

Page: **Yöneticiler** (`/#/yonetim/yoneticiler`, menu group Kişiler). It lists the admins of the selected site (name, e-mail, phone, since when,
and a status: **Etkin**, **Davet bekliyor** = invited but the invite page is not finished, or **Hesap devre dışı**). You can invite a new admin,
get a fresh link for a pending one, or take the admin role away.

- **A security gap was closed:** since slice 1 any admin could add, change or delete any `site_members` row through the API, including their
  own and the last admin's. Migration 0012 takes those rights away. Three checked functions replace them: `list_site_admins`,
  `add_site_admin`, `remove_site_admin`.
- **The rules are in the database, not in the screen:**
  - only an **active admin of that site** can call them;
  - you **cannot remove yourself**. Only an active admin can call the function, so at least one admin always stays;
  - a person can become admin only if they already belong to **this company** (a resident or a member of one of its sites) or are a brand-new
    account with no link anywhere (what the invite creates). Every other case gets the same answer, so nobody can probe which accounts exist;
  - a deactivated person cannot become admin; the site row is locked while a change runs (two admins cannot remove each other at once).
- **Inviting** goes through the Edge Function `invite-resident` (new actions `invite-admin` and `admin-link`). It creates the account with the
  secret key, then calls `add_site_admin` **with the caller's own token**, so the audit log names the admin who invited, not "nobody". The new
  admin gets a one-time link, like a resident (copy it or send it by WhatsApp: there is no e-mail yet). A link is given only for an admin of that
  site who has not finished the invite page; an admin who already finished resets the password by e-mail.
  **Deploy the function after changing it:** `npx supabase functions deploy invite-resident`.
- **Audit log:** an admin change is logged with the caller's name **and the name of the person** who was added or removed (a small trigger on
  `audit_log` writes `person` into those rows), for example "Yönetici Bir · Silindi · Yönetici: Berk Admin".
- **Fixing things by hand:** the SQL Editor (the `postgres` role) can still change `site_members` directly, for example to rescue a site that
  has lost its admin. The rules above apply to people who are logged in to the portal.
- **Not built (named on purpose):** roles other than admin (Görevli, Denetçi: Faz 2), switching off a person's whole account from this page
  (do it in Sakinler for residents), changing an admin's e-mail.

### Gecikme tazminatı: the late-fee engine (slice 14)

Page: **Gecikme Tazminatı** (`/#/yonetim/gecikme-tazminati`, menu group Finans). It shows the fees that are due **today**, one line per overdue
debt. You untick what you do not want and press **Onayla ve yaz**. **Nothing is written before that, and nothing is ever written by itself**
(no timer, no job: a scheduled run is slice 16 and will still only run what you allow).

- **The rule** (settings page: `rules.late_fee_rate` % per month, `late_fee_method`, `grace_days`; defaults 5, daily, 0). A debt is late from its
  due date + grace days + 1. The fee is **simple interest** (no interest on interest) on the money that was **still unpaid on each late day**,
  worked out from the real payment dates (the Istanbul day). A payment made on day d still counts as late for day d.
  - `daily`: the sum over the late days of (unpaid amount) x rate / 100 / 30
  - `monthly`: every started 30-day block counts in full: (unpaid amount on the first day of the block) x rate / 100
  - not charged: lines of the type `Gecikme Tazminatı`, lines of the type `Devir Bakiyesi` (old carried debt; the user chose this), cancelled lines.
    Only **approved** payments count: cancelling a payment makes the fee grow again at the next run.
- **Never twice.** Each fee line is linked to its debt (`charges.late_fee_source_id`) and says up to which day it was calculated
  (`late_fee_through`). A run only writes the NEW part: (fee up to today) - (everything already written for that debt).
  `apply_late_fees` locks the site, works the numbers out again under the lock and compares them with what the admin saw
  (count and total in kuruş), so two admins or two tabs cannot write the same fee twice. A request id makes a double click harmless.
  The day is set by the server: a list seen before midnight and approved after it is refused (`preview_outdated`).
- **Cancel = forgive, delete = undo.** A cancelled (void) fee line counts as already written: the same period is **never charged again** (the user
  chose this). To undo a mistaken run, **delete** the batch (Borçlandırma > Toplu işlemler > Sil, only in the first 15 minutes): nothing is left
  and the run can be repeated.
- **A fee written too high** (a payment dated in the past was entered later, or the rate was lowered) is **never taken back by itself**. The page
  lists it under "Fazla yazılmış tazminatlar" and the admin cancels that line by hand. Changing the rate, the method or the grace makes the
  calculation start again from the due date with the new values: the missing part is written, the extra part is shown.
- **A debt that has fee lines cannot just disappear:** `void_charge` and `void_charge_batch` answer `has_late_fees` (cancel the fee lines first), and
  `delete_charge_batch` answers `batch_has_late_fees`. A fee line is visible to the same people as its debt (owner-only debt: owner-only fee) and
  has the due date and month of its debt, so it sits right after it in the statement. The resident gets a bell message.
- **Limits written down:** a run above 10 000 000 TL is refused (`amount_too_large`); the legal texts say 5 % a month (KMK md. 20): the page warns when the
  rate is above 5 or the "started month" method is used, and the texts are drafts that a lawyer must check. The lock in `apply_late_fees` cannot be
  proved from one session (two sessions at once), so it has no break test.

### E-posta bildirimleri: e-mail notifications (slice 15)

Card: **Ayarlar > E-posta bildirimleri** (switch, sender name and address, a test button, and a status panel). The e-mails go through **Brevo**
(chosen by the user). Two groups are sent: **money** (new debt, payment receipt, cancelled payment, havale notice and its result) and
**announcements**. **Requests are bell-only** (the `email_requests` choice on the Profil page is stored but not used yet).

- **How it works.** A trigger on `public.notifications` queues one row in `private.email_outbox` for every bell message of those two groups
  (same person, same text). Every minute the database (pg_cron + pg_net) calls the Edge Function `send-emails`, which takes the rows that are due
  (`email_claim_batch`), sends **one e-mail per person and group** (a late-fee run makes ONE e-mail, not ten), and reports each result back
  (`email_finish`). Nobody can read or write the queue from a browser; it is in the `private` schema without grants.
- **Off by default.** Nothing is queued until the admin switches it on (`companies.settings.email.enabled`, with a sender name and address). The first
  switch-on does not send old messages. A resident can switch each group off on the Profil page (a choice never made counts as ON).
- **Who gets e-mail.** Only an **active** person who **finished the invite page** (KVKK text accepted) and has an address.
- **The delay is on purpose.** A new-debt e-mail waits **16 minutes** (the batch undo window is 15): delete a wrong batch in time and nobody gets
  an e-mail. Other e-mails wait 2 minutes; an announcement with a start time waits for it. Deleting the unread bell message cancels the e-mail.
- **Everything is checked again when a row is claimed** (a read bell message is not deleted, so it cannot be the only guard): the company is still on,
  the person is still active, consenting and not opted out, and the **source still exists** (debt not cancelled, payment not cancelled, announcement
  still published, notice still in the same state). A row that fails a check is cancelled with a short reason (`source_gone`, `opted_out`, ...).
- **A problem of the provider does not cost messages.** 401 (bad key), 402 (account not active), 403, 429 (rate limit) and a complaint about the sender are
  **account-level**: the run stops, every waiting row stays (no try is used up) and the status panel shows the error. Only a 400 about one message fails
  that message. A 5xx or no answer is retried with growing waits (1 min, 5, 15, 1 h, 3 h; five tries). The daily cap (default 250, Brevo free = 300) counts
  e-mails, not rows. A retry resends **the same rows** under the same `send_id`.
- **Safety of the timer.** The cron call carries a random token made inside the database (Vault, `email_cron_secret`); it can only say "process the
  queue". The **project's secret key is never stored in the database** (Supabase's own example does that: we do not). The function address is a Vault
  secret (`email_function_url`) set **once per environment**, so a local database never calls production.

**Set-up (once; the user does the secret steps in their own terminal, never in a chat):**

1. In Brevo: create an account, add and **verify the sender** (Senders), and create an **API key** (SMTP & API > API keys).
2. In a normal terminal window (not inside Claude Code, so the key never enters a chat or a transcript):
   `npx supabase secrets set BREVO_API_KEY=<the key>`. Optional: `SITE_URL` (links in the e-mails, default the Pages address), `EMAIL_DAILY_CAP`.
3. Deploy the function (needs `--yes` in agent mode): `npx supabase functions deploy send-emails`. It has `verify_jwt = false` (see `config.toml`): the cron
   call has no login, so the function checks the token (run) or the login (test) itself.
4. Tell the database the address of the function, once: in the SQL Editor
   `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-emails', 'email_function_url');`
5. In the portal: Ayarlar > E-posta bildirimleri: sender name, the **verified** sender address, Kaydet, **Test e-postası gönder** (it mails only the
   admin's own address), and only then switch **E-posta göndermeyi aç** on.

**Supabase's own e-mails (invite link, password reset) are a different thing and a readiness gap.** The built-in Supabase mail service is heavily
rate-limited and only for team members. Before real residents use "forgot password", set a custom SMTP in the Supabase dashboard (Authentication >
Emails > SMTP) with the SMTP login and an **SMTP key** from Brevo (not the API key); the Brevo free daily limit (300) is **shared** with the
notifications. Not part of this slice's code.

**Testing:** `npm test` (107 logic tests of the function); `npx supabase test db` (162 checks of the queue, the claim and the settings, on a fresh
`db reset`); `npm run test:emails` calls the real function through the real API against a **fake Brevo** on this computer (72 checks, including the whole
cron > pg_net > gateway > function chain). Start the local stack for it with
`BREVO_API_KEY=local-test-key-not-real BREVO_API_URL=http://<docker gateway>:18099/v3 SITE_URL=http://localhost:5173/aen-bina-yon/ npx supabase start ...`
(the gateway is `docker network inspect supabase_network_aen-bina-yon --format '{{(index .IPAM.Config 0).Gateway}}'`). After changing function code run
`docker restart supabase_edge_runtime_aen-bina-yon`. `scripts/dev/browser-s15.mjs` is the real-browser check. Two things the integration test taught:
the API refuses an `UPDATE`/`DELETE` **without WHERE** (pgTAP as superuser cannot see it), and an **empty** environment value must count as "not set".

**Known limits:** requests are not e-mailed; no bounce or complaint handling (Brevo's own dashboard shows them); in the rare case that an answer is lost a
message can arrive twice but is never lost; the footer links to the Profil page (there is no one-click unsubscribe header); the daily cap is a setting of
the function, not of the database; **Brevo becomes a data processor: the KVKK text must name it before the switch is turned on (a lawyer item, the texts are
drafts)**; to look at the queue: `select status, count(*) from private.email_outbox group by 1;` (no addresses in the status panel).

### Testing havale notices on the hosted demo

Use the sample IBAN `TR33 0006 1005 1978 6457 8413 26` (Havale Onayları → "Hesapları düzenle") and a **made-up**
PDF or PNG, never a real bank slip: dekonts are personal financial data, GitHub Pages is a demo host, and files
of rejected or cancelled notices are not deleted yet. Put the tenant and the owner on the same unit, send a notice
as the tenant, approve it as the admin, then check the receipt (PDF), the resident pages and "Elle ödeme gir".
Before real residents join, the KVKK text must cover dekont uploads and how long they are kept.

### Testing requests on the hosted demo

Use **made-up photos** (a plant, a wall), never your real home or people: photos are private, but GitHub Pages is a demo host, and
the photos of cancelled requests are not deleted yet. Put the tenant and the owner on the same unit, open a request as the tenant
with up to 3 photos, then work through it as the admin: change the status, write a public answer and an **internal note** (the tenant
must never see the note and must get no notification for it), solve it, rate it as the tenant, reopen it. On an iPhone, check that a
photo taken upright is accepted and comes out upright. Before real residents join, the KVKK text must cover request photos and how
long they are kept.

### Testing the resident panel with your own account

An invite is a one-time link (nothing is e-mailed). Use an address that is **not** the admin's, for
example a "+" alias of your own mailbox. Open the link in a private window or another browser, so the
admin session is not replaced. Set the move-in date to today or earlier. The best test is two accounts
on one unit: an owner and a tenant. Then add a "Demirbaş" charge to that unit: the owner sees it, the
tenant does not.

### Login, invites and password reset

Pages: `/#/giris` (login, "Beni hatırla"), `/#/sifremi-unuttum`, `/#/sifre-yenile` (reset),
`/#/auth/onay` (accept an invite). Closed signups: accounts only come from invites.

**How the e-mail links work.** Supabase links end in `<site>/#access_token=...&type=invite`. Our
router also uses the hash, so `main.tsx` first runs `handleAuthRedirect()`
(`src/lib/auth-redirect.ts`): it reads the tokens, removes them from the address bar **before
anything else**, saves the session, then opens the right page. `supabase-js` is told not to read
the URL itself (`detectSessionInUrl: false`). The router is created only after that
(`createAppRouter()` in `src/app/router.tsx`).

**Free plan limits (important).** The built-in Supabase e-mail service only sends to the e-mail
addresses of the members of your Supabase organization (other addresses fail with
`email_address_not_authorized`) and sends at most 2 e-mails per hour. Custom templates are refused
too, so `supabase/templates/*.html` are **not pushed**. **Before real residents are invited, set up
custom SMTP** (Authentication → SMTP settings).

**Do not turn the two Turkish templates on yet.** They link to `/#/auth/onay?token_hash=…`, but no code in the app reads
`token_hash` (nothing calls `verifyOtp`). With them on, invite and password-reset links would stop working. The default
Supabase e-mails work. Reading `token_hash` has to be built first; only then un-comment the template blocks in
`config.toml`, run `config diff`, and `config push`.

**Testing links without sending e-mail** (local stack): create a link with the admin API, then open
it in a browser. Always pass `redirect_to`, otherwise Supabase uses the production site URL:

```bash
curl -s -X POST http://127.0.0.1:54321/auth/v1/admin/generate_link \
  -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"type":"invite","email":"x@test.local","redirect_to":"http://localhost:5173/aen-bina-yon/"}'
```

Only `http://localhost:5173/**` and the Pages URL are allowed as redirect addresses.

### Two-step login for admins (migration 0025)

Profilim > **2 adımlı giriş**: an admin scans a QR code with an authenticator app (TOTP; Supabase Auth keeps the secret) and proves it with
one code. From then on the login asks for the 6-digit code after the password. It is the admin's own choice and never required; a strip on the admin pages
offers it while it is off, and "Gösterme" hides the strip for good.

- **The database enforces it, not the page.** A login token says how strong the login was (`aal1` password, `aal2` password + code). With
  two-step login on, an `aal1` token is no admin: no tables, reports, payments or files. What the person sees as a resident of their own flat
  does not change. `invite-resident` works with the secret key, so it asks `my_second_step()` as the caller.
- **A new function that reads `site_members` or `company_owners` itself** must ask `private.second_step_ok()` too (test 25 checks this).
- **"Şifremi unuttum" is only one step:** the code comes before the new password. Changing the password on the Profile page checks the old one
  with a throw-away client (`checkPassword`), because a normal login would replace the strong session by a weak one.
- **Removing a phone asks for the password.** A second phone can be added, and should be: Supabase has no recovery codes.
- **Lost phone and no second one:** be sure who is asking (call them), then in the SQL Editor:
  ```sql
  delete from auth.mfa_factors where user_id = (select id from auth.users where email = '<e-mail of the admin>');
  ```
- **Order of a release:** the migration first, then the function, then the website (the pages call `my_second_step()` at login).

## Company owner and sites (migration 0015)

A management company may start with **no site**. Its **owner** (`company_owners`, "Şirket yöneticisi") can sign in anyway,
reads the quote requests and contact messages, and is the only one who adds a site (page `/#/yonetim/siteler`, or the
"İlk sitenizi ekleyin" box shown on any page that needs a site).

- An owner is an **admin of every site** of the company (triggers write the `site_members` rows), so bells, e-mails and
  every older rule include them. `remove_site_admin` refuses to take an owner out.
- A site admin who is not an owner **cannot** add a site, switch the owner's account off, change the owner's name or phone,
  or get a sign-in link for the owner (the invite function refuses).
- Nobody writes `company_owners` from the browser. Set up the first owner by hand (never with `seed.sql`). The owner
  comes in through an **invite**, so they choose their own password and accept the KVKK text; no password changes hands.
  1. First the project needs custom SMTP (Brevo) in Authentication → Emails, so mail reaches people outside your team,
     and Site URL = the portal address. Keep Supabase's **default** invite e-mail: the files in `supabase/templates/`
     send a link the app cannot read yet (see "Free plan limits").
  2. Authentication → Users → **Invite user** (the owner's e-mail). Copy the new user's id.
  3. Right away, before the person opens the e-mail, run in the SQL Editor:

     ```sql
     with company as (
       insert into public.companies (name) values ('<company name>') returning id
     )
     insert into public.company_owners (company_id, profile_id)
     select company.id, '<user-uuid>' from company;
     ```

  4. The person opens the link, sets a password, ticks KVKK and lands in the admin panel. They write their name on Profil.

- A company **without** an owner (the demo) works as before, except that its site admins can no longer add sites.
- **Rollout order:** apply `0015` and deploy `invite-resident` **before** publishing the new front end: signing in reads
  `company_owners`.
- Still company-wide, not per site: bank accounts, due day, grace days and the late-fee rate.
- Tests: `supabase/tests/database/15_company_owners.test.sql`, `scripts/dev/browser-s16.mjs`, breaks `scripts/dev/breaks/s16-*.py`.

## Staff and phone verification

- **Staff** (`/#/yonetim/staff`, sidebar "Staff"): people who work for the buildings (site manager, caretaker, cleaner, security,
  gardener, technician, pool attendant, other). One person can work at several sites, with one or more roles at each.
  Staff belong to the company: every admin of the company sees them; the sites and roles of a site are seen and changed by the
  admins of that site. Staff are **records only**: no account, no sign-in, no `site_members` row, so nobody gets new rights.
  Their own account (more rights than a resident) is designed later.
- **Phone verification is a MOCK.** There is no SMS provider. `request_phone_code` answers with the code (`demo_code`) and the
  page shows it as a "Demo SMS". Only a hash of the code is stored; a code works 10 minutes, 5 tries, one new code per 30 seconds.
  A person verifies their own phone (Profil / Profilim); an admin can do it for a resident (Residents → Edit). **Before real use**,
  send the code by SMS inside `request_phone_code` (or an Edge Function) and stop returning `demo_code`.
- **Payroll** (Staff → receipt icon, `/#/yonetim/staff/<id>/payroll`): one row per person, building and month. The amounts (gross pay,
  additions, SGK and unemployment shares, income and stamp tax, other deductions, optional employer cost) come from the
  accountant, OR are calculated from a rate (%) you write (0021): SGK, unemployment, stamp tax and employer shares on gross +
  additions, income tax on that base minus the SGK and unemployment shares. No rate is in code; a new month starts with the
  person's last rates. The database calculates these amounts and the net pay; the form shows the same numbers as a preview. A Kapıcı at two buildings gets one payroll per building.
  Salaries are seen only by the admins of the paying building (not by other admins of the company). The payslip (bordro) PDF is
  made in the browser (`src/features/payroll/components/PayslipDocument.tsx`) and shows the FULL national ID (it is the
  employee's own document); a draft is marked "DRAFT".
- The full edit popup (Residents → pencil): personal details with phone verification, national ID, move-in date, and for a tenant
  the owner of the flat or store, saved together.
- Tests: `supabase/tests/database/18_phone_verification_staff.test.sql`, `src/features/staff/`, `src/features/phone/`,
  `src/features/admin/StaffPage.test.tsx`.

## A copy for a customer (own domain)

Customer values go into the customer's **private** repository, never into this public one.

| What | Where |
|---|---|
| Name, logo, phone, address, tax number, accounts | `src/config/site.ts` (`public/images/logo.svg`, `public/favicon.svg`) |
| Bank transfer only (no card checkout, no card wording) | `onlinePayment: false` in `site.ts` |
| Not a demo any more | `demo: false`; `site.test.ts` then refuses leftover example values |
| Site served from the domain root | repository variable / build variable `VITE_BASE_PATH=/` |
| Which origin the functions allow, and where invite and e-mail links lead | secret `SITE_URL=https://the-domain/` (without it only the demo address works) |
| Login and password-reset redirects | `site_url` and `additional_redirect_urls` in `supabase/config.toml` |
| Visitor checks after a rollout | `LIVE_SITE=… LIVE_API=… LIVE_KEY=<public key> python3 scripts/ops/live-check.py` |

Never run `supabase/seed.sql` on a customer project: it adds demo data and turns the **fake** card payment on.

## Where things are

| Path | What |
|---|---|
| `src/config/site.ts` | **All placeholders** (firma adı, telefon, IBAN, adres). Edit this first. |
| `src/app/routes.tsx` | The route table (public, resident, admin) |
| `src/app/layouts/` | Public, Resident and Admin layouts |
| `src/features/` | One folder per area (`public`, `auth`, later `resident`, `admin`) |
| `src/lib/` | `supabase.ts`, `auth.ts`, `auth-guard.tsx`, `format.ts` (TRY money, GG.AA.YYYY dates) |
| `src/components/ui/` | shadcn/ui components (generated code, edit freely) |
| `src/index.css` | Theme tokens: "Derin Teal + Sıcak Amber", light and dark |
| `.github/workflows/deploy.yml` | Lint, test, build, deploy to Pages on every push to `main` |

## To do: CAPTCHA on the login (waits for a Cloudflare account)

Stops programs that try thousands of passwords. It does not have to wait for the domain: a widget has a list of addresses.

1. **The owner:** free account at cloudflare.com > Turnstile > add a widget, type **Managed**, hostname `imndllnuri.github.io` (add the own domain later).
   It gives a **site key** (public) and a **secret key** (never in a chat or in this repository).
2. **Code first:** the site key as a `VITE_` variable; the widget's token goes with `signInWithPassword` and `resetPasswordForEmail`, and also with
   `checkPassword` (Profile page: it logs in too). Publish this and try it.
3. **Only then** the owner turns CAPTCHA on in Supabase (Authentication > Attack Protection, provider Turnstile, secret key). Turned on before step 2
   is live, **nobody can log in**. To go back: turn it off there.

Also open before real customers: own domain and hosting (not GitHub Pages), Supabase Pro (backups), real company details in `src/config/site.ts`,
custom SMTP, the fake card payment and SMS code off, `seed-scale.mjs --remove --live`, KVKK texts checked by a lawyer.

## Limits: big sites (for later)

The API gives at most **1000 rows per answer** (`max_rows`). Measured with `scripts/dev/seed-scale.mjs`
(a fake company: 6 sites, 1 608 flats, 2 883 accounts, 53 staff; local, or `--live` for the hosted demo; `--remove` deletes it). Many sites together are fine; **one** very big site is not. The expected size
is about 300 flats per site, so this was left for later on purpose. Cut **without a warning**:

- from about 550 flats in one site (more than 1000 residency records): the people list of "Duyuru" (choose
  persons), the report "Sakin listesi", and who read an announcement;
- from 1000 flats in one site: Daireler, every flat picker, "Borç listesi" and "Hazirun cetveli".

To fix it when needed: read these lists in parts, or say on the page that the list is cut. The report "Tahsilat" already
reads every payment in parts (`fetchCollections`), draws 200 rows at a time, and warns when its number of payments is not
the number the database counts. Borçlandırma
(1000) and Tahsilatlar (500, or 1000 for all buildings) already say so. "Gecikme Tazminatı" draws one row per late
debt, so it gets slow with thousands of them.

## Notes

- `vite.config.ts` has `base: '/aen-bina-yon/'` (the repo name). Use `'/'` with a custom domain.
- Never put a `service_role` key in a `VITE_` variable. Those end up in the public bundle.
- GitHub Pages is a **demo** host. Do not enter real resident data here. A "Demo" badge is shown
  in every header (`demo: true` in `src/config/site.ts`).
