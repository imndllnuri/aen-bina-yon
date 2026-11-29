import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2, MailCheck, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { ErrorBlock, FormError, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { saveEmailSettings, sendTestEmail } from '@/features/emailSettings/api'
import { categoryLabel, emailSettingsErrorMessage, failureMessage, providerProblemMessage, testErrorMessage } from '@/features/emailSettings/lib/messages'
import type { EmailStatus } from '@/features/emailSettings/lib/parse'
import { emailSettingsSchema, type EmailSettingsValues } from '@/features/emailSettings/lib/schemas'
import { useEmailStatus, useRefreshEmailStatus } from '@/features/emailSettings/queries'
import { formatDateTime } from '@/lib/format'
import { CheckboxField } from './CheckboxField'

function StatusBlock({ status }: { status: EmailStatus }) {
  return (
    <section aria-label="E-posta durumu" className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Durum</dt>
          <dd className="font-medium">{status.enabled ? 'Açık' : 'Kapalı'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Zamanlayıcı</dt>
          <dd className="font-medium">{status.cronReady ? 'Hazır' : 'Kurulum gerekli'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Son başarılı gönderim</dt>
          <dd className="font-medium">{status.lastOkAt ? formatDateTime(status.lastOkAt) : '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Bekleyen</dt>
          <dd className="font-medium tabular-nums">{status.waiting}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Son 7 günde gönderilen</dt>
          <dd className="font-medium tabular-nums">{status.sent7d}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Başarısız / iptal edilen (7 gün)</dt>
          <dd className="font-medium tabular-nums">
            {status.failed7d} / {status.cancelled7d}
          </dd>
        </div>
      </dl>
      {!status.cronReady && (
        <p role="note" className="rounded-lg border border-highlight/60 bg-highlight/10 p-3">
          Zamanlayıcı henüz kurulmadı: e-postalar sıraya girer ama gönderilmez. Kurulumu sistemi kuran kişi bir kez yapar (README: “E-posta kurulumu”).
        </p>
      )}
      {status.lastError && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          {providerProblemMessage(status.lastError)}
          {status.lastErrorAt ? ` (${formatDateTime(status.lastErrorAt)})` : ''}
        </p>
      )}
      {status.failures.length > 0 && (
        <div>
          <h3 className="font-medium">Son başarısız e-postalar</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            {status.failures.map((f, i) => (
              <li key={`${f.at}-${i}`}>
                {categoryLabel(f.category)}: {failureMessage(f.error)} ({formatDateTime(f.at)})
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function EmailForm({ companyId, status }: { companyId: string; status: EmailStatus }) {
  const refresh = useRefreshEmailStatus()
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<EmailSettingsValues>({
    resolver: zodResolver(emailSettingsSchema),
    defaultValues: { enabled: status.enabled, fromName: status.fromName ?? '', fromAddress: status.fromAddress ?? '', replyTo: status.replyTo ?? '' },
  })

  const onSubmit = async (values: EmailSettingsValues) => {
    setError(null)
    try {
      await saveEmailSettings(companyId, values)
      await refresh()
      reset(values)
      toast.success('E-posta ayarları kaydedildi.')
    } catch (caught) {
      setError(emailSettingsErrorMessage(caught))
    }
  }

  const test = async () => {
    setTesting(true)
    const result = await sendTestEmail(companyId)
    setTesting(false)
    await refresh()
    if (result.ok) toast.success('Test e-postası gönderildi. Kendi gelen kutunuzu (ve gereksiz kutusunu) kontrol edin.')
    else toast.error(testErrorMessage(result.error))
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <CheckboxField
        control={control}
        name="enabled"
        id="em-enabled"
        label="E-posta göndermeyi aç"
        hint="Kapalıyken hiçbir e-posta sıraya girmez. Açtığınızda eski bildirimler gönderilmez, yalnızca bundan sonrakiler."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="em-name" label="Gönderen adı" error={errors.fromName?.message} hint="Sakinlerin gelen kutusunda görünür (örneğin site adı).">
          {(props) => <Input {...props} {...register('fromName')} maxLength={60} autoComplete="off" />}
        </FormField>
        <FormField id="em-address" label="Gönderen adresi" error={errors.fromAddress?.message} hint="Brevo’da “Gönderenler” bölümünde doğruladığınız adres.">
          {(props) => <Input {...props} {...register('fromAddress')} inputMode="email" autoComplete="off" />}
        </FormField>
      </div>
      <FormField id="em-reply" label="Yanıt adresi (isteğe bağlı)" error={errors.replyTo?.message} hint="Bir sakin e-postayı yanıtlarsa gideceği adres. Boşsa gönderen adresi kullanılır.">
        {(props) => <Input {...props} {...register('replyTo')} inputMode="email" autoComplete="off" />}
      </FormField>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isSubmitting || !isDirty}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          Kaydet
        </Button>
        <Button type="button" variant="outline" onClick={() => void test()} disabled={testing || isDirty || !status.fromAddress}>
          {testing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MailCheck aria-hidden="true" />}
          Test e-postası gönder (kendi adresinize)
        </Button>
      </div>
      {isDirty && <p className="text-xs text-muted-foreground">Test için önce değişiklikleri kaydedin.</p>}
    </form>
  )
}

/** Ayarlar: the e-mail notifications. Off by default; the status block shows what the sender is doing and what went wrong. */
export function EmailSettingsCard({ companyId }: { companyId: string }) {
  const query = useEmailStatus(companyId)
  return (
    <Card size="sm">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>E-posta bildirimleri</CardTitle>
          <CardDescription>
            Sakinlere yeni borç, ödeme makbuzu, havale sonucu ve duyuru e-postası gönderir (Brevo ile). Talepler için e-posta yoktur: yalnızca zil bildirimi gelir.
          </CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching} aria-label="E-posta durumunu yenile">
          {query.isFetching ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending && <LoadingBlock />}
        {query.isError && <ErrorBlock text="E-posta durumu şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void query.refetch()} />}
        {query.data && (
          <>
            <StatusBlock status={query.data} />
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                <b>Yeni borç</b> e-postası 16 dakika sonra gider: yanlış borçlandırmayı 15 dakika içinde silerseniz sakine hiç e-posta gitmez. Diğerleri yaklaşık 2 dakika sonra gider.
              </li>
              <li>E-posta yalnızca davet sayfasını tamamlamış (KVKK metnini onaylamış) sakinlere gider. Her sakin Profil sayfasından gruplara ayrı ayrı kapatabilir.</li>
              <li>Bir kişiye aynı anda gelen bildirimler tek e-postada toplanır. Günlük sınır 250 e-postadır.</li>
            </ul>
            {/* The form starts again only when the SAVED values change (after a save), never on a refresh while the person is typing. */}
            <EmailForm key={[query.data.enabled, query.data.fromName, query.data.fromAddress, query.data.replyTo].join('|')} companyId={companyId} status={query.data} />
          </>
        )}
      </CardContent>
    </Card>
  )
}
