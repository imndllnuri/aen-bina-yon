import { describe, expect, it } from 'vitest'
import type { Json } from '@/lib/database.types'
import { parseEmailStatus } from './parse'

const answer = (over: Record<string, Json> = {}): Json => ({
  enabled: true, from_name: 'Site X Yönetimi', from_address: 'bildirim@ornek.com', reply_to: null, cron_ready: true, last_error: null, last_error_at: null, last_ok_at: '2026-11-29T10:00:00Z',
  waiting: 2, sent_7d: 14, failed_7d: 1, cancelled_7d: 3, failures: [{ category: 'finance', error: 'bad_request', at: '2026-11-28T09:00:00Z' }], ...over,
})

describe('parseEmailStatus', () => {
  it('reads the answer of get_email_status', () => {
    expect(parseEmailStatus(answer())).toEqual({
      enabled: true, fromName: 'Site X Yönetimi', fromAddress: 'bildirim@ornek.com', replyTo: null, cronReady: true, lastError: null, lastErrorAt: null, lastOkAt: '2026-11-29T10:00:00Z',
      waiting: 2, sent7d: 14, failed7d: 1, cancelled7d: 3, failures: [{ category: 'finance', error: 'bad_request', at: '2026-11-28T09:00:00Z' }],
    })
  })
  it('keeps the last provider problem', () => {
    const s = parseEmailStatus(answer({ last_error: 'unauthorized', last_error_at: '2026-11-29T11:00:00Z' }))
    expect(s).toMatchObject({ lastError: 'unauthorized', lastErrorAt: '2026-11-29T11:00:00Z' })
  })
  it('accepts a company that never saved anything (no sender yet)', () => {
    const s = parseEmailStatus(answer({ enabled: false, from_name: null, from_address: null, reply_to: null, last_ok_at: null, failures: [] }))
    expect(s).toMatchObject({ enabled: false, fromName: null, fromAddress: null, replyTo: null, lastOkAt: null, failures: [] })
  })
  it('turns a failure without a text code into "failed"', () => expect(parseEmailStatus(answer({ failures: [{ category: 'announcement', error: null, at: 'x' }] })).failures[0]?.error).toBe('failed'))
  it.each([
    ['not an object', null], ['an array', []], ['failures that are not a list', answer({ failures: 'x' })], ['enabled that is not true/false', answer({ enabled: 'yes' })],
    ['cron_ready missing', answer({ cron_ready: null })], ['a negative count', answer({ waiting: -1 })], ['a count with a fraction', answer({ sent_7d: 1.5 })],
    ['a count as text', answer({ failed_7d: '1' })], ['a sender name that is a number', answer({ from_name: 5 })], ['a failure that is not an object', answer({ failures: ['x'] })],
    ['a failure without a day', answer({ failures: [{ category: 'finance', error: 'x', at: null }] })],
  ])('refuses %s (the card then shows "could not load" instead of a wrong state)', (_n, json) => {
    expect(() => parseEmailStatus(json as Json)).toThrow(/email status/)
  })
})
