import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, ShieldAlert, ShieldCheck, Smartphone } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { ErrorBlock, FormError, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { authMessages, checkPassword } from '@/features/auth/auth-api'
import { CodeField } from '@/features/auth/CodeStep'
import { confirmDevice, fetchDevices, removeDevice, startDevice, type Device, type NewDevice } from '@/features/auth/second-step'
import { AUTH_QUERY_KEY } from '@/lib/auth'
import { formatDateTime } from '@/lib/format'

const GENERIC = 'İşlem şu anda yapılamadı. Lütfen biraz sonra tekrar deneyin.'

/** Scan the picture with the app, then prove it with one code. Nothing is switched on before that. */
function AddDevice({ device, onDone, onCancel }: { device: NewDevice; onDone: () => Promise<void>; onCancel: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (code.length !== 6 || busy) return
    setBusy(true)
    setError(null)
    const result = await confirmDevice(device.id, code)
    if (result.ok) await onDone()
    else {
      setError(authMessages[result.reason])
      setCode('')
    }
    setBusy(false)
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4 rounded-lg border p-4">
      <ol className="list-decimal space-y-4 pl-5 text-sm">
        <li>Telefonunuza bir doğrulama uygulaması kurun: Google Authenticator, Microsoft Authenticator ya da benzeri.</li>
        <li>
          Uygulamada “+” düğmesine basın ve bu resmi okutun:
          {/* white behind it: a camera cannot read a dark picture */}
          <img src={device.qr} alt="Doğrulama uygulamasıyla okutulacak QR kodu" width={256} height={256} className="mt-2 size-64 rounded-lg bg-white p-2" />
          <details className="mt-2">
            <summary className="cursor-pointer text-muted-foreground">Resmi okutamıyorum</summary>
            <p className="mt-1">Uygulamada “kurulum anahtarı gir” seçin ve bu anahtarı yazın:</p>
            <code className="mt-1 block rounded bg-muted p-2 break-all select-all">{device.secret}</code>
          </details>
        </li>
        <li>Uygulamada gördüğünüz kodu buraya yazın:</li>
      </ol>
      <CodeField id="new-device-code" value={code} onChange={setCode} />
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || code.length !== 6}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Onayla ve aç
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Vazgeç
        </Button>
      </div>
    </form>
  )
}

/** Removing a phone asks for the password: an unlocked computer alone must not be able to switch two-step login off. */
function RemoveDialog({ device, last, email, onClose, onDone }: { device: Device; last: boolean; email: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (password === '' || busy) return
    setBusy(true)
    setError(null)
    const check = await checkPassword(email, password)
    const result = check.ok ? await removeDevice(device.id) : check
    if (result.ok) {
      await onDone()
      return
    }
    setError(result.reason === 'invalid-credentials' ? 'Şifre hatalı.' : authMessages[result.reason])
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{last ? '2 adımlı giriş kapatılsın mı?' : 'Bu cihaz kaldırılsın mı?'}</DialogTitle>
            <DialogDescription>
              {last ? 'Bu son cihazınız. Kaldırırsanız hesabınıza yalnızca şifreyle girilebilir.' : 'Bu cihazdaki kodlar artık çalışmaz. Diğer cihazınızla giriş yapmaya devam edersiniz.'}
            </DialogDescription>
          </DialogHeader>
          <FormField id="remove-device-password" label="Şifreniz" required>
            {(props) => <Input {...props} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />}
          </FormField>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Vazgeç
            </Button>
            <Button type="submit" variant="destructive" disabled={busy || password === ''}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {last ? 'Kapat' : 'Kaldır'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Profilim, for admins: two-step login on, off, and a second phone. */
export function SecondStepCard({ userId, email }: { userId: string; email: string }) {
  const queryClient = useQueryClient()
  const key = ['second-step', 'devices', userId]
  const devices = useQuery({ queryKey: key, queryFn: fetchDevices })
  const [adding, setAdding] = useState<NewDevice | null>(null)
  const [starting, setStarting] = useState(false)
  const [removing, setRemoving] = useState<Device | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: key }), queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY })])
  const start = async () => {
    setStarting(true)
    setError(null)
    try {
      setAdding(await startDevice())
    } catch {
      setError(GENERIC)
    }
    setStarting(false)
  }
  const on = (devices.data?.length ?? 0) > 0

  return (
    <Card size="sm" id="iki-adim">
      <CardHeader>
        <CardTitle>2 adımlı giriş</CardTitle>
        <CardDescription>Şifrenizden sonra telefonunuzdaki 6 haneli kod da istenir. Şifreniz çalınsa bile kimse yönetim paneline giremez.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {devices.isPending && <LoadingBlock />}
        {devices.isError && <ErrorBlock text="2 adımlı giriş bilgisi şu anda okunamadı. Lütfen tekrar deneyin." onRetry={() => void devices.refetch()} />}
        {devices.data && (
          <>
            <p role="status" className="flex items-center gap-2 font-medium">
              {on ? <ShieldCheck className="size-5 text-primary" aria-hidden="true" /> : <ShieldAlert className="size-5 text-destructive" aria-hidden="true" />}
              {on ? '2 adımlı giriş açık' : '2 adımlı giriş kapalı'}
            </p>
            {on && (
              <ul className="divide-y rounded-lg border" aria-label="Cihazlar">
                {devices.data.map((device, i) => (
                  <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="flex items-center gap-2">
                      <Smartphone className="size-4 text-muted-foreground" aria-hidden="true" /> Cihaz {i + 1} · eklendi: {formatDateTime(device.addedAt)}
                    </span>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRemoving(device)} aria-label={`Cihaz ${i + 1} kaldır`}>
                      Kaldır
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {devices.data.length === 1 && !adding && (
              <p className="rounded-lg border border-highlight/60 bg-highlight/10 p-3 text-sm">
                İkinci bir cihaz da ekleyin (eski bir telefon ya da tablet). Telefonunuzu kaybederseniz hesabınıza onunla girersiniz.
              </p>
            )}
            {adding ? (
              <AddDevice
                key={adding.id}
                device={adding}
                onCancel={() => setAdding(null)}
                onDone={async () => {
                  await refresh()
                  setAdding(null)
                  toast.success(on ? 'Cihaz eklendi.' : '2 adımlı giriş açıldı.')
                }}
              />
            ) : (
              <Button variant={on ? 'outline' : 'default'} onClick={() => void start()} disabled={starting}>
                {starting && <Loader2 className="animate-spin" aria-hidden="true" />}
                {on ? 'Başka cihaz ekle' : '2 adımlı girişi aç'}
              </Button>
            )}
            <FormError message={error} />
          </>
        )}
        {removing && devices.data && (
          <RemoveDialog
            device={removing}
            last={devices.data.length === 1}
            email={email}
            onClose={() => setRemoving(null)}
            onDone={async () => {
              await refresh()
              setRemoving(null)
              toast.success('Cihaz kaldırıldı.')
            }}
          />
        )}
      </CardContent>
    </Card>
  )
}
