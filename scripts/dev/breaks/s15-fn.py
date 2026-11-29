# Breaks of supabase/functions/send-emails/index.ts (slice 15): the real integration test (npm run test:emails, with the fake Brevo) must fail for each.
# Not listed (equivalent in the test): the "not configured" answer when the Brevo key is missing (the local stack always has a made-up key).
TARGET = 'supabase/functions/send-emails/index.ts'
TEST_COMMAND = 'npm run test:emails 2>&1'
BREAKS = [
 ('N01', 'anybody can start a run (no token check)', "return (await tokenOk(admin, req)) ? await run(admin) : fail('forbidden')", "return await run(admin)"),
 ('N02', 'any token is accepted', "  return data === true\n", "  return true\n"),
 ('N03', 'the token is read from another header (the cron call is refused)', "req.headers.get('x-cron-secret')", "req.headers.get('x-cron-token')"),
 ('N04', 'the test e-mail does not check that the caller is an admin of the company', "  if (error) return fail(error.code === '42501' ? 'forbidden' : 'failed')\n", "  if (false) return fail('failed')\n"),
 ('N05', 'the test e-mail goes to the sender address instead of the admin', "toEmail: me.email, toName: me.full_name ?? null,", "toEmail: fromAddress, toName: me.full_name ?? null,"),
 ('N06', 'the test e-mail is sent from another sender', "const group = { fromName, fromAddress, toEmail", "const group = { fromName, fromAddress: 'someone@else.example', toEmail"),
 ('N07', 'the daily cap default is 0 (nothing is ever sent)', "intFromEnv(Deno.env.get('EMAIL_DAILY_CAP'), 250, 0, 100000)", "intFromEnv(Deno.env.get('EMAIL_DAILY_CAP'), 0, 0, 100000)"),
 ('N08', 'after an account problem the run keeps sending', "const outcome: Outcome = stop ? { kind: 'release', code: stop.code, delaySeconds: stop.delaySeconds } : await sendGroup(apiKey, group, siteUrl)", "const outcome: Outcome = await sendGroup(apiKey, group, siteUrl)"),
 ('N09', 'a sent e-mail is reported as a retry', "? { p_result: 'sent', p_provider_ref: outcome.ref, p_error: null, p_delay_seconds: 0 }", "? { p_result: 'retry', p_provider_ref: outcome.ref, p_error: null, p_delay_seconds: 60 }"),
 ('N10', 'a failed e-mail is reported as a retry', "? { p_result: 'failed', p_provider_ref: null, p_error: outcome.code, p_delay_seconds: 0 }", "? { p_result: 'retry', p_provider_ref: null, p_error: outcome.code, p_delay_seconds: 60 }"),
 ('N11', 'the waiting time after a problem is not passed on', "p_error: outcome.code, p_delay_seconds: outcome.delaySeconds }", "p_error: outcome.code, p_delay_seconds: 0 }"),
 ('N12', 'the idempotency key is the send id alone (a retry reuses it)', "const key = await idempotencyKeyFor(group.sendId, group.attempts)", "const key = group.sendId"),
 ('N14', 'the e-mail is built with another portal address', "const mail = buildEmail(group, siteUrl)", "const mail = buildEmail(group, 'https://example.org/')"),
 ('N15', 'a logged-in person is not recognised (auth none only)', "withSupabase({ auth: ['user', 'none'], cors: 'disabled' }", "withSupabase({ auth: 'none', cors: 'disabled' }"),
 ('N16', 'the test e-mail always says "sent"', "  return code ? fail(code) : json({ ok: true })", "  return json({ ok: true })"),
 ('N17', 'the function logs the address it sends to', "  const mail = buildEmail(group, siteUrl)\n", "  const mail = buildEmail(group, siteUrl)\n  console.log('sending to', group.toEmail)\n"),
 ('N18', 'the function logs the cron token', "  const { data } = await admin.rpc('email_check_token', { p_token: token })\n", "  console.log('token', token)\n  const { data } = await admin.rpc('email_check_token', { p_token: token })\n"),
 ('N19', 'the key is posted in the wrong header', "headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },", "headers: { 'x-api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },"),
 ('N20', 'a network problem is not turned into "no answer"', "    return { status: 0, body: null, retryAfter: null }\n  }\n}\n\n/** Is this", "    return { status: 200, body: null, retryAfter: null }\n  }\n}\n\n/** Is this"),
]
