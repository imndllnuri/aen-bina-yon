import { FunctionsHttpError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchEmailStatus, saveEmailSettings, sendTestEmail } from './api'

const client = vi.hoisted(() => ({ rpc: vi.fn(), functions: { invoke: vi.fn() } }))
vi.mock('@/lib/supabase', () => ({ supabase: client }))
beforeEach(() => {
  client.rpc.mockReset()
  client.functions.invoke.mockReset()
})
const httpError = (status: number, body: unknown) => new FunctionsHttpError(new Response(JSON.stringify(body), { status }))

const status = { enabled: false, from_name: null, from_address: null, reply_to: null, cron_ready: false, last_error: null, last_error_at: null, last_ok_at: null, waiting: 0, sent_7d: 0, failed_7d: 0, cancelled_7d: 0, failures: [] }

describe('fetchEmailStatus', () => {
  it('asks for one company and reads the answer', async () => {
    client.rpc.mockResolvedValue({ data: status, error: null })
    expect(await fetchEmailStatus('c1')).toMatchObject({ enabled: false, waiting: 0, failures: [] })
    expect(client.rpc).toHaveBeenCalledWith('get_email_status', { p_company: 'c1' })
  })
  it('throws what the database says', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not allowed' } })
    await expect(fetchEmailStatus('c1')).rejects.toMatchObject({ code: '42501' })
  })
  it('throws when the answer is not what was promised', async () => {
    client.rpc.mockResolvedValue({ data: { enabled: true }, error: null })
    await expect(fetchEmailStatus('c1')).rejects.toThrow(/email status/)
  })
})

describe('saveEmailSettings', () => {
  const values = { enabled: true, fromName: 'Site X', fromAddress: 'bildirim@ornek.com', replyTo: '' }
  it('sends every field to the checked function', async () => {
    client.rpc.mockResolvedValue({ data: null, error: null })
    await saveEmailSettings('c1', values)
    expect(client.rpc).toHaveBeenCalledWith('save_email_settings', { p_company: 'c1', p_enabled: true, p_from_name: 'Site X', p_from_address: 'bildirim@ornek.com', p_reply_to: '' })
  })
  it('sends "off" as off and a reply address as it is (not fixed values)', async () => {
    client.rpc.mockResolvedValue({ data: null, error: null })
    await saveEmailSettings('c1', { enabled: false, fromName: 'Site Y', fromAddress: 'y@ornek.com', replyTo: 'yanit@ornek.com' })
    expect(client.rpc).toHaveBeenCalledWith('save_email_settings', { p_company: 'c1', p_enabled: false, p_from_name: 'Site Y', p_from_address: 'y@ornek.com', p_reply_to: 'yanit@ornek.com' })
  })
  it('throws what the database says', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'email_incomplete' } })
    await expect(saveEmailSettings('c1', values)).rejects.toMatchObject({ message: 'email_incomplete' })
  })
})

describe('sendTestEmail', () => {
  it('asks the function for a test e-mail of that company', async () => {
    client.functions.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await sendTestEmail('c1')).toEqual({ ok: true })
    expect(client.functions.invoke).toHaveBeenCalledWith('send-emails', { body: { action: 'test', companyId: 'c1' } })
  })
  it('turns the JSON error of the function into { ok: false, error: <code> }', async () => {
    client.functions.invoke.mockResolvedValue({ data: null, error: httpError(502, { ok: false, error: 'unauthorized' }) })
    expect(await sendTestEmail('c1')).toEqual({ ok: false, error: 'unauthorized' })
  })
  it('says "failed" when the HTTP answer has no code', async () => {
    client.functions.invoke.mockResolvedValue({ data: null, error: httpError(500, 'not json') })
    expect(await sendTestEmail('c1')).toEqual({ ok: false, error: 'failed' })
  })
  it('says "failed" for any other error and when the call throws', async () => {
    client.functions.invoke.mockResolvedValue({ data: null, error: new Error('network') })
    expect(await sendTestEmail('c1')).toEqual({ ok: false, error: 'failed' })
    client.functions.invoke.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await sendTestEmail('c1')).toEqual({ ok: false, error: 'failed' })
  })
  it('does not call an answer without ok: true a success', async () => {
    client.functions.invoke.mockResolvedValue({ data: { hello: 1 }, error: null })
    expect(await sendTestEmail('c1')).toEqual({ ok: false, error: 'failed' })
  })
})
