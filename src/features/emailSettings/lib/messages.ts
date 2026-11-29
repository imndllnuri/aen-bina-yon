const GENERIC = 'İşlem şu anda yapılamadı. Lütfen biraz sonra tekrar deneyin.'

/** What the database answers when the settings are saved. */
export function emailSettingsErrorMessage(error: unknown): string {
  const e = error as { message?: string; code?: string } | null | undefined
  switch (e?.message) {
    case 'email_incomplete':
      return 'E-postayı açmak için gönderen adı ve gönderen adresi gerekli.'
    case 'email_address_invalid':
      return 'Gönderen adresi geçerli bir e-posta adresi olmalı.'
    case 'email_reply_invalid':
      return 'Yanıt adresi geçerli bir e-posta adresi olmalı.'
    case 'email_name_invalid':
      return 'Gönderen adı en fazla 60 karakter olabilir.'
  }
  if (e?.code === '42501' || e?.message === 'not allowed') return 'Bu işlem için yetkiniz yok.'
  return GENERIC
}

/** What the sender function answers to the test e-mail (codes of supabase/functions/send-emails/logic.ts). */
export const testErrorMessages: Record<string, string> = {
  forbidden: 'Bu işlem için yetkiniz yok.',
  invalid_request: GENERIC,
  not_configured: 'Brevo API anahtarı henüz tanımlanmamış. Kurulum adımlarındaki “API anahtarı” bölümünü tamamlayın.',
  not_ready: 'Önce gönderen adresini kaydedin, sonra test edin.',
  unauthorized: 'Brevo API anahtarı geçersiz ya da silinmiş. Brevo’da yeni bir anahtar oluşturup kurulumu tekrarlayın.',
  account_not_active: 'Brevo hesabınız henüz etkin değil ya da gönderim hakkı bitti. Brevo panelini kontrol edin.',
  sender_rejected: 'Brevo bu gönderen adresini kabul etmedi. Adresi Brevo’da “Gönderenler” bölümünde doğrulayın.',
  rate_limited: 'Brevo şu anda çok fazla istek aldığını söylüyor. Birkaç dakika sonra tekrar deneyin.',
  provider_error: 'Brevo e-postayı kabul etmedi ya da yanıt vermedi. Biraz sonra tekrar deneyin.',
  failed: GENERIC,
}
export const testErrorMessage = (code: string) => testErrorMessages[code] ?? GENERIC

/** The last problem of the provider, as shown in the status block. */
export const providerProblemMessages: Record<string, string> = {
  unauthorized: 'Brevo API anahtarı geçersiz. E-postalar bekliyor, hiçbiri kaybolmadı.',
  account_not_active: 'Brevo hesabı etkin değil ya da gönderim hakkı bitti. E-postalar bekliyor.',
  sender_rejected: 'Brevo gönderen adresini kabul etmedi (Brevo’da doğrulanmamış olabilir). E-postalar bekliyor.',
  forbidden: 'Brevo bu isteğe izin vermedi (gönderen ya da IP kısıtı olabilir). E-postalar bekliyor.',
  rate_limited: 'Brevo istek sınırına ulaşıldı. E-postalar biraz sonra yeniden denenecek.',
}
export const providerProblemMessage = (code: string) => providerProblemMessages[code] ?? 'Brevo bir sorun bildirdi. E-postalar bekliyor.'

/** Why one message failed (a code stored in the queue, never an address). */
export function failureMessage(code: string): string {
  if (code === 'bad_request') return 'Adres ya da içerik Brevo tarafından reddedildi'
  if (code === 'network') return 'Brevo’ya ulaşılamadı'
  const http = /^http_(\d{3})$/.exec(code)
  if (http) return `Brevo ${http[1]} yanıtı verdi`
  return 'Gönderilemedi'
}

export const categoryLabel = (category: string) => (category === 'announcement' ? 'Duyuru' : 'Borç ve ödeme')
