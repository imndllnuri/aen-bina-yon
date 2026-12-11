import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Smartphone } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { FormField } from '@/components/FormField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AUTH_QUERY_KEY, loadAuthState, useSignOut } from '@/lib/auth'
import { authMessages, type AuthFailure } from './auth-api'
import { AuthShell, ProblemNote } from './AuthShell'
import { enterCode } from './second-step'

const onlyDigits = (text: string) => text.replace(/\D/g, '').slice(0, 6)

/** The 6-digit field: phones show the number keys, and password managers can fill in the code. */
export function CodeField({ id, value, onChange, error, autoFocus }: { id: string; value: string; onChange: (code: string) => void; error?: string; autoFocus?: boolean }) {
  return (
    <FormField id={id} label="6 haneli kod" required error={error}>
      {(props) => (
        <Input
          {...props}
          value={value}
          onChange={(event) => onChange(onlyDigits(event.target.value))}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          placeholder="123456"
          className="h-12 max-w-48 text-center text-xl tracking-[0.3em] tabular-nums"
        />
      )}
    </FormField>
  )
}

/** After the password: the code from the app. When it is right, the state "who is logged in" is read again and the page moves on. */
export function CodeStep({ email }: { email: string | undefined }) {
  const queryClient = useQueryClient()
  const signOut = useSignOut()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AuthFailure | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (code.length !== 6 || busy) return
    setBusy(true)
    setFailure(null)
    const result = await enterCode(code)
    if (result.ok) {
      await queryClient.fetchQuery({ queryKey: AUTH_QUERY_KEY, queryFn: loadAuthState, staleTime: 0 }).catch(() => queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY }))
    } else {
      setFailure(result.reason)
      setCode('')
    }
    setBusy(false)
  }

  return (
    <AuthShell icon={Smartphone} title="Telefonunuzdaki kod" description="Hesabınızda 2 adımlı giriş açık. Doğrulama uygulamanızı açın ve gördüğünüz kodu yazın.">
      <p className="rounded-lg bg-muted p-3 text-sm">
        Hesap: <strong>{email}</strong>
      </p>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <CodeField id="second-step-code" value={code} onChange={setCode} autoFocus />
        {failure && <ProblemNote>{authMessages[failure]}</ProblemNote>}
        <Button type="submit" size="lg" disabled={busy || code.length !== 6} className="h-11 w-full text-base">
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {busy ? 'Kontrol ediliyor…' : 'Devam et'}
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">Telefonunuzu kaybettiyseniz ve eklediğiniz başka bir cihaz yoksa, sistemi kuran kişiyle iletişime geçin.</p>
      <Button variant="outline" onClick={() => void signOut()}>
        Çıkış yap
      </Button>
    </AuthShell>
  )
}
