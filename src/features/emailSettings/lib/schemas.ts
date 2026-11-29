import { z } from 'zod'

// The same rules as save_email_settings in the database (the database checks again).
const ADDRESS = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/

const optionalAddress = (label: string) =>
  z
    .string()
    .trim()
    .max(254, `${label} en fazla 254 karakter olabilir.`)
    .refine((v) => v === '' || ADDRESS.test(v.toLowerCase()), `${label} geçerli bir e-posta adresi olmalı.`)

export const emailSettingsSchema = z
  .object({
    enabled: z.boolean(),
    fromName: z.string().trim().max(60, 'Gönderen adı en fazla 60 karakter olabilir.'),
    fromAddress: optionalAddress('Gönderen adresi'),
    replyTo: optionalAddress('Yanıt adresi'),
  })
  .superRefine((values, ctx) => {
    if (!values.enabled) return
    if (values.fromName === '') ctx.addIssue({ code: 'custom', path: ['fromName'], message: 'E-postayı açmak için gönderen adını yazın.' })
    if (values.fromAddress === '') ctx.addIssue({ code: 'custom', path: ['fromAddress'], message: 'E-postayı açmak için gönderen adresini yazın.' })
  })

export type EmailSettingsValues = z.infer<typeof emailSettingsSchema>
