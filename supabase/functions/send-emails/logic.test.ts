import { describe, expect, it } from 'vitest'
import {
  backoffSeconds,
  brevoPayload,
  buildEmail,
  buildTestEmail,
  classifyResponse,
  corsHeadersFor,
  DEFAULT_SITE_URL,
  escapeHtml,
  groupBySend,
  idempotencyKeyFor,
  intFromEnv,
  normalizeSiteUrl,
  parseRequest,
  parseRows,
  portalLink,
  STATUS_FOR,
  subjectFor,
  testErrorFor,
  type Group,
  type Row,
} from './logic'

const SEND = '11111111-1111-4111-8111-111111111111'
const ROW = (n: number) => `22222222-2222-4222-8222-22222222222${n}`

const row = (over: Partial<Row> = {}): Row => ({
  sendId: SEND, rowId: ROW(1), attempts: 1, toEmail: 'ali@ornek.com', toName: 'Ali Veli', category: 'finance', kind: 'charge', title: 'Yeni borç',
  body: 'Aidat · Kasım 2026: ₺1.000,00 · son ödeme 15.11.2026', link: '/borclarim', fromName: 'Site X Yönetimi', fromAddress: 'bildirim@ornek.com', replyTo: null, ...over,
})
const group = (rows: Row[]): Group => groupBySend(rows)[0] as Group
const raw = (over: Record<string, unknown> = {}) => ({
  send_id: SEND, row_id: ROW(1), attempts: 1, to_email: 'ali@ornek.com', to_name: 'Ali Veli', category: 'finance', kind: 'charge', title: 'Yeni borç', body: 'x', link: '/borclarim',
  from_name: 'Site X Yönetimi', from_address: 'bildirim@ornek.com', reply_to: null, ...over,
})

describe('parseRequest', () => {
  it('knows "run"', () => expect(parseRequest({ action: 'run' })).toEqual({ ok: true, value: { action: 'run' } }))
  it('knows "test" with a company id, which it makes lower case', () => {
    const id = 'abcdef01-2345-4678-9abc-def012345678'   // has letters, so upper and lower case really differ
    expect(parseRequest({ action: 'test', companyId: id.toUpperCase() })).toEqual({ ok: true, value: { action: 'test', companyId: id } })
  })
  it.each([
    ['a text', 'run'], ['null', null], ['an array', ['run']], ['no action', {}], ['an unknown action', { action: 'send' }],
    ['"test" without a company', { action: 'test' }], ['"test" with a bad company id', { action: 'test', companyId: 'abc' }], ['"test" with a number', { action: 'test', companyId: 5 }],
  ])('refuses %s', (_name, body) => expect(parseRequest(body)).toEqual({ ok: false }))
  it('ignores extra fields on "run" (nothing the caller sends can steer it)', () => {
    expect(parseRequest({ action: 'run', to: 'x@y.com', limit: 1000 })).toEqual({ ok: true, value: { action: 'run' } })
  })
})

describe('status codes and CORS', () => {
  it('has an HTTP status for every error', () => {
    expect(STATUS_FOR.forbidden).toBe(403)
    expect(STATUS_FOR.invalid_request).toBe(400)
    expect(STATUS_FOR.not_configured).toBe(503)
    expect(STATUS_FOR.not_ready).toBe(409)
    expect(STATUS_FOR.failed).toBe(500)
    for (const code of ['sender_rejected', 'unauthorized', 'account_not_active', 'rate_limited', 'provider_error'] as const) expect(STATUS_FOR[code]).toBe(502)
  })
  it('allows only our own pages from a browser', () => {
    expect(corsHeadersFor('https://imndllnuri.github.io')['Access-Control-Allow-Origin']).toBe('https://imndllnuri.github.io')
    expect(corsHeadersFor('http://localhost:5173')['Access-Control-Allow-Origin']).toBe('http://localhost:5173')
    expect(corsHeadersFor('https://evil.example')['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeadersFor('https://imndllnuri.github.io.evil.example')['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeadersFor(null)['Access-Control-Allow-Origin']).toBeUndefined()
  })
  it('says that the answer depends on the origin', () => expect(corsHeadersFor(null).Vary).toBe('Origin'))
  it('allows the project’s own address (SITE_URL) instead of the demo', () => {
    const own = 'https://Portal.Ornek.com.tr/'
    expect(corsHeadersFor('https://portal.ornek.com.tr', own)['Access-Control-Allow-Origin']).toBe('https://portal.ornek.com.tr')
    expect(corsHeadersFor('http://localhost:5173', own)['Access-Control-Allow-Origin']).toBe('http://localhost:5173')
    expect(corsHeadersFor('https://imndllnuri.github.io', own)['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeadersFor('https://portal.ornek.com.tr.evil.example', own)['Access-Control-Allow-Origin']).toBeUndefined()
  })
  it.each(['', undefined, null, 'portal.ornek.com.tr', 'http://portal.ornek.com.tr'])('treats a SITE_URL of %j as not set', (value) => {
    expect(corsHeadersFor('https://portal.ornek.com.tr', value)['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeadersFor('https://imndllnuri.github.io', value)['Access-Control-Allow-Origin']).toBe('https://imndllnuri.github.io')
  })
})

describe('settings from the environment', () => {
  it('accepts an https address and adds the closing slash', () => {
    expect(normalizeSiteUrl('https://portal.ornek.com')).toBe('https://portal.ornek.com/')
    expect(normalizeSiteUrl('https://x.github.io/app')).toBe('https://x.github.io/app/')
    expect(normalizeSiteUrl('  https://x.github.io/app/  ')).toBe('https://x.github.io/app/')
  })
  it('accepts the local test address', () => expect(normalizeSiteUrl('http://localhost:5173/aen-bina-yon/')).toBe('http://localhost:5173/aen-bina-yon/'))
  it.each(['http://portal.ornek.com/', 'javascript:alert(1)', 'https://a b.com', 'https://x.com/"><script>', '', undefined, null, 'ftp://x.com/'])(
    'falls back to the live address for %s', (value) => expect(normalizeSiteUrl(value as string)).toBe(DEFAULT_SITE_URL))
  it('reads whole numbers inside a range, otherwise the default', () => {
    expect(intFromEnv('100', 250, 0, 1000)).toBe(100)
    expect(intFromEnv('0', 250, 0, 1000)).toBe(0)
    expect(intFromEnv('abc', 250, 0, 1000)).toBe(250)
    expect(intFromEnv('1.5', 250, 0, 1000)).toBe(250)
    expect(intFromEnv('-1', 250, 0, 1000)).toBe(250)
    expect(intFromEnv('5000', 250, 0, 1000)).toBe(250)
    expect(intFromEnv(undefined, 40, 1, 200)).toBe(40)
    expect(intFromEnv('', 40, 1, 200)).toBe(40)
  })
  it('treats an empty or blank value as "not set", even when 0 is allowed (an empty cap must not stop every e-mail)', () => {
    expect(intFromEnv('', 250, 0, 100000)).toBe(250)
    expect(intFromEnv('   ', 250, 0, 100000)).toBe(250)
    expect(intFromEnv('0', 250, 0, 100000)).toBe(0)
  })
})

describe('parseRows', () => {
  it('reads a row of email_claim_batch', () => {
    expect(parseRows([raw()])).toEqual([row({ body: 'x' })])
  })
  it('keeps the optional fields as null', () => {
    const [r] = parseRows([raw({ to_name: null, body: null, link: null, reply_to: null })])
    expect(r).toMatchObject({ toName: null, body: null, link: null, replyTo: null })
  })
  it('keeps a reply address', () => expect(parseRows([raw({ reply_to: 'yanit@ornek.com' })])[0]?.replyTo).toBe('yanit@ornek.com'))
  it.each([
    ['no list', null], ['a text', 'x'], ['an object', {}],
  ])('gives nothing for %s', (_n, data) => expect(parseRows(data)).toEqual([]))
  it.each([
    ['a bad send id', { send_id: 'x' }], ['a bad row id', { row_id: 'x' }], ['no address', { to_email: null }], ['no title', { title: '' }], ['no sender name', { from_name: null }],
    ['no sender address', { from_address: null }], ['an unknown group', { category: 'requests' }], ['tries as text', { attempts: '1' }], ['tries with a fraction', { attempts: 1.5 }],
  ])('leaves out a row with %s (its lease runs out and the database sees it again)', (_n, over) => {
    expect(parseRows([raw(over), raw({ row_id: ROW(2) })])).toHaveLength(1)
  })
  it('skips things that are not rows', () => expect(parseRows([null, 5, 'x', raw()])).toHaveLength(1))
})

describe('groupBySend', () => {
  it('makes one group of the rows of one send, and takes the highest number of tries', () => {
    const groups = groupBySend([row({ rowId: ROW(1), attempts: 1 }), row({ rowId: ROW(2), attempts: 3 })])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.rows).toHaveLength(2)
    expect(groups[0]?.attempts).toBe(3)
  })
  it('keeps two sends apart, in the order they came', () => {
    const other = '33333333-3333-4333-8333-333333333333'
    const groups = groupBySend([row(), row({ sendId: other, rowId: ROW(2), toEmail: 'b@ornek.com' }), row({ rowId: ROW(3) })])
    expect(groups.map((g) => g.sendId)).toEqual([SEND, other])
    expect(groups[0]?.rows).toHaveLength(2)
    expect(groups[1]?.toEmail).toBe('b@ornek.com')
  })
  it('is empty for no rows', () => expect(groupBySend([])).toEqual([]))
})

describe('escapeHtml and portalLink', () => {
  it('escapes everything that could start HTML', () => expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;'))
  it('leaves normal Turkish text alone', () => expect(escapeHtml('Çalışkan Öğrenci ₺1.000,00')).toBe('Çalışkan Öğrenci ₺1.000,00'))
  it('builds a link with the hash route of the portal', () => expect(portalLink('https://x.com/app/', '/borclarim')).toBe('https://x.com/app/#/borclarim'))
  it.each([null, '', 'borclarim', 'https://evil.example', '//evil.example', '/a b', '/../x?y=1', '/<script>', `/${'a'.repeat(100)}`])('opens the portal itself for the link %s', (link) => {
    expect(portalLink('https://x.com/app/', link)).toBe('https://x.com/app/')
  })
})

describe('subjectFor', () => {
  it('uses the title of a single finance message', () => expect(subjectFor(group([row()]))).toBe('Yeni borç'))
  it('says "Duyuru:" before the title of a single announcement', () => expect(subjectFor(group([row({ category: 'announcement', title: 'Su kesintisi' })]))).toBe('Duyuru: Su kesintisi'))
  it('counts several finance messages', () => expect(subjectFor(group([row(), row({ rowId: ROW(2) }), row({ rowId: ROW(3) })]))).toBe('3 yeni bildirim'))
  it('counts several announcements', () => expect(subjectFor(group([row({ category: 'announcement' }), row({ category: 'announcement', rowId: ROW(2) })]))).toBe('2 yeni duyuru'))
  it('cuts a very long title', () => expect(subjectFor(group([row({ title: 'x'.repeat(300) })])).length).toBe(150))
})

describe('buildEmail', () => {
  const SITE = 'https://x.com/app/'
  it('greets the person by name, lists the message and links to the page of the message', () => {
    const { subject, html } = buildEmail(group([row()]), SITE)
    expect(subject).toBe('Yeni borç')
    expect(html).toContain('Merhaba Ali Veli,')
    expect(html).toContain('<b>Yeni borç</b>')
    expect(html).toContain('Aidat · Kasım 2026: ₺1.000,00')
    expect(html).toContain('href="https://x.com/app/#/borclarim"')
  })
  it('greets without a name when there is none', () => expect(buildEmail(group([row({ toName: null })]), SITE).html).toContain('<p>Merhaba,</p>'))
  it('lists every message of a digest and links to the portal (not to one page)', () => {
    const { html } = buildEmail(group([row({ title: 'Birinci' }), row({ rowId: ROW(2), title: 'İkinci', link: '/odemelerim' })]), SITE)
    expect(html).toContain('Birinci')
    expect(html).toContain('İkinci')
    expect(html).toContain('href="https://x.com/app/"')
    expect(html).not.toContain('#/odemelerim')
  })
  it('shows at most 20 messages and says how many more there are', () => {
    const rows = Array.from({ length: 25 }, (_, i) => row({ rowId: `22222222-2222-4222-8222-2222222222${String(10 + i)}`, title: `Mesaj ${i + 1}` }))
    const { html } = buildEmail(group(rows), SITE)
    expect(html).toContain('Mesaj 20')
    expect(html).not.toContain('Mesaj 21')
    expect(html).toContain('… ve 5 bildirim daha.')
  })
  it('escapes the name, the title and the text (nothing a person wrote can become HTML)', () => {
    const { html } = buildEmail(group([row({ toName: '<img src=x onerror=alert(1)>', title: '<b>x</b>', body: '<script>alert(1)</script>' })]), SITE)
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).toContain('<b>&lt;b&gt;x&lt;/b&gt;</b>')   // the title is escaped too
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
  it('has a footer with the company name and a link to the preferences on the Profil page', () => {
    const { html } = buildEmail(group([row({ fromName: 'Site <X> Yönetimi' })]), SITE)
    expect(html).toContain('Site &lt;X&gt; Yönetimi portalındaki bildirim tercihleriniz')
    expect(html).toContain('href="https://x.com/app/#/profil"')
  })
  it('does not print a body line when there is no body', () => expect(buildEmail(group([row({ body: null })]), SITE).html).not.toContain('<br>'))
})

describe('buildTestEmail', () => {
  it('says that it is a test, who it is for, and has the footer', () => {
    const { subject, html } = buildTestEmail('Ayşe', 'Site X Yönetimi', 'https://x.com/app/')
    expect(subject).toBe('Test e-postası')
    expect(html).toContain('Merhaba Ayşe,')
    expect(html).toContain('test e-postasıdır')
    expect(html).toContain('Site X Yönetimi portalının e-posta ayarları çalışıyor')
    expect(html).toContain('#/profil')
  })
  it('escapes the company name', () => expect(buildTestEmail(null, '<i>x</i>', 'https://x.com/app/').html).not.toContain('<i>'))
})

describe('brevoPayload', () => {
  const mail = { subject: 'Konu', html: '<p>x</p>' }
  const g = group([row()])
  it('has the sender, one recipient with a name, the subject, the html, the key and tags', () => {
    expect(brevoPayload(g, mail, 'KEY')).toEqual({
      sender: { name: 'Site X Yönetimi', email: 'bildirim@ornek.com' },
      to: [{ email: 'ali@ornek.com', name: 'Ali Veli' }],
      subject: 'Konu', htmlContent: '<p>x</p>', headers: { idempotencyKey: 'KEY' }, tags: ['bildirim', 'finance'],
    })
  })
  it('leaves the name out when there is none', () => expect(brevoPayload(group([row({ toName: null })]), mail, 'K').to).toEqual([{ email: 'ali@ornek.com' }]))
  it('adds the reply address only when there is one', () => {
    expect(brevoPayload(g, mail, 'K')).not.toHaveProperty('replyTo')
    expect(brevoPayload(group([row({ replyTo: 'yanit@ornek.com' })]), mail, 'K').replyTo).toEqual({ email: 'yanit@ornek.com' })
  })
  it('puts the group in the tags', () => expect(brevoPayload(group([row({ category: 'announcement' })]), mail, 'K').tags).toEqual(['bildirim', 'announcement']))
  it('sends to exactly ONE person', () => expect(brevoPayload(g, mail, 'K').to).toHaveLength(1))
})

describe('idempotencyKeyFor', () => {
  it('looks like a version 4 uuid', async () => expect(await idempotencyKeyFor(SEND, 1)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))
  it('is the same for the same try', async () => expect(await idempotencyKeyFor(SEND, 2)).toBe(await idempotencyKeyFor(SEND, 2)))
  it('is different for the next try (a retry is never answered "duplicate" because of an earlier try)', async () => expect(await idempotencyKeyFor(SEND, 1)).not.toBe(await idempotencyKeyFor(SEND, 2)))
  it('is different for another send', async () => expect(await idempotencyKeyFor(SEND, 1)).not.toBe(await idempotencyKeyFor('33333333-3333-4333-8333-333333333333', 1)))
})

describe('backoffSeconds', () => {
  it('waits longer after every failed try: 1 minute, 5, 15, 1 hour, 3 hours', () => {
    expect([1, 2, 3, 4, 5].map(backoffSeconds)).toEqual([60, 300, 900, 3600, 10800])
  })
  it('stays at the last step for higher numbers, and at the first for nonsense', () => {
    expect(backoffSeconds(9)).toBe(10800)
    expect(backoffSeconds(0)).toBe(60)
    expect(backoffSeconds(-3)).toBe(60)
  })
})

describe('classifyResponse', () => {
  it.each([200, 201, 202])('%i is sent, and keeps the provider reference', (status) => {
    expect(classifyResponse(status, { messageId: '<abc@relay>' }, null, 1)).toEqual({ kind: 'sent', ref: '<abc@relay>' })
  })
  it('is sent even when the answer has no reference', () => expect(classifyResponse(201, null, null, 1)).toEqual({ kind: 'sent', ref: null }))
  it('cuts a very long reference', () => expect((classifyResponse(201, { messageId: 'x'.repeat(500) }, null, 1) as { ref: string }).ref).toHaveLength(200))
  it.each(['duplicate_parameter', 'duplicate_request'])('treats the 400 "%s" as sent (the provider already has this try)', (code) => {
    expect(classifyResponse(400, { code, message: 'x' }, null, 1)).toEqual({ kind: 'sent', ref: 'duplicate' })
  })
  it('releases on 401: the key is wrong, no message is to blame', () => expect(classifyResponse(401, { code: 'unauthorized' }, null, 1)).toEqual({ kind: 'release', code: 'unauthorized', delaySeconds: 900 }))
  it('releases on 402: the account is not active', () => expect(classifyResponse(402, null, null, 1)).toEqual({ kind: 'release', code: 'account_not_active', delaySeconds: 1800 }))
  it('releases on 403', () => expect(classifyResponse(403, null, null, 1)).toEqual({ kind: 'release', code: 'forbidden', delaySeconds: 1800 }))
  it('releases on 429 and waits as long as the provider says (at least a minute, at most an hour)', () => {
    expect(classifyResponse(429, null, '120', 1)).toEqual({ kind: 'release', code: 'rate_limited', delaySeconds: 120 })
    expect(classifyResponse(429, null, '5', 1)).toMatchObject({ delaySeconds: 60 })
    expect(classifyResponse(429, null, '999999', 1)).toMatchObject({ delaySeconds: 3600 })
    expect(classifyResponse(429, null, '90.2', 1)).toMatchObject({ delaySeconds: 91 })
  })
  it('waits 5 minutes on 429 when the provider says nothing useful', () => {
    expect(classifyResponse(429, null, null, 1)).toMatchObject({ delaySeconds: 300 })
    expect(classifyResponse(429, null, 'later', 1)).toMatchObject({ delaySeconds: 300 })
    expect(classifyResponse(429, null, '0', 1)).toMatchObject({ delaySeconds: 300 })
  })
  it.each([
    ['a complaint about the sender', { code: 'invalid_parameter', message: 'Sender is not valid' }],
    ['the account being checked', { code: 'account_under_validation', message: 'x' }],
    ['a domain problem', { code: 'DNS records not properly configured', message: 'x' }],
    ['DMARC', { code: 'DMARC policy requires domain authentication', message: 'x' }],
  ])('releases on a 400 that is %s (the sender, not the message)', (_n, body) => {
    expect(classifyResponse(400, body, null, 1)).toEqual({ kind: 'release', code: 'sender_rejected', delaySeconds: 1800 })
  })
  it('releases on "not enough credits" as an account problem', () => expect(classifyResponse(400, { code: 'not_enough_credits', message: 'x' }, null, 1)).toMatchObject({ kind: 'release', code: 'account_not_active' }))
  it('fails one message on a plain 400 (a bad address)', () => expect(classifyResponse(400, { code: 'invalid_parameter', message: 'email is invalid' }, null, 1)).toEqual({ kind: 'failed', code: 'bad_request' }))
  it('fails one message on another 4xx, with the status as its code', () => expect(classifyResponse(422, null, null, 1)).toEqual({ kind: 'failed', code: 'http_422' }))
  it('retries a 5xx with a waiting time that grows with the number of tries', () => {
    expect(classifyResponse(503, null, null, 1)).toEqual({ kind: 'retry', code: 'http_503', delaySeconds: 60 })
    expect(classifyResponse(500, null, null, 3)).toEqual({ kind: 'retry', code: 'http_500', delaySeconds: 900 })
  })
  it('retries when there was no answer at all', () => expect(classifyResponse(0, null, null, 2)).toEqual({ kind: 'retry', code: 'network', delaySeconds: 300 }))
  it('reads text bodies and nonsense without failing', () => {
    expect(classifyResponse(400, 'oops', null, 1)).toEqual({ kind: 'failed', code: 'bad_request' })
    expect(classifyResponse(500, [1, 2], null, 1)).toMatchObject({ kind: 'retry' })
  })
})

describe('testErrorFor', () => {
  it('is nothing when the test mail was sent', () => expect(testErrorFor({ kind: 'sent', ref: null })).toBeNull())
  it('names the account-level problems', () => {
    expect(testErrorFor({ kind: 'release', code: 'unauthorized', delaySeconds: 1 })).toBe('unauthorized')
    expect(testErrorFor({ kind: 'release', code: 'account_not_active', delaySeconds: 1 })).toBe('account_not_active')
    expect(testErrorFor({ kind: 'release', code: 'rate_limited', delaySeconds: 1 })).toBe('rate_limited')
    expect(testErrorFor({ kind: 'release', code: 'sender_rejected', delaySeconds: 1 })).toBe('sender_rejected')
    expect(testErrorFor({ kind: 'release', code: 'forbidden', delaySeconds: 1 })).toBe('sender_rejected')
  })
  it('calls everything else a provider error', () => {
    expect(testErrorFor({ kind: 'failed', code: 'bad_request' })).toBe('provider_error')
    expect(testErrorFor({ kind: 'retry', code: 'network', delaySeconds: 1 })).toBe('provider_error')
  })
})
