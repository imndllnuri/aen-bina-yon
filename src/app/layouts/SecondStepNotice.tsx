import { ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { useAuthState } from '@/lib/auth'

const KEY = 'aen-second-step-notice-off'

function wasHidden(userId: string): boolean {
  try {
    return localStorage.getItem(KEY) === userId
  } catch {
    return false
  }
}

/** Offers two-step login on the admin pages while it is off. It is a choice: "Gösterme" hides the offer for this person on this device. */
export function SecondStepNotice() {
  const auth = useAuthState()
  const { pathname } = useLocation()
  const [hidden, setHidden] = useState(false)
  if (hidden || pathname === '/yonetim/profil' || auth.data?.status !== 'signed-in' || auth.data.secondStep !== 'off') return null
  const userId = auth.data.session.user.id
  if (wasHidden(userId)) return null
  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(KEY, userId)
    } catch {
      /* then it is hidden until the page is loaded again */
    }
  }
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2 text-sm print:hidden">
      <p className="flex min-w-60 flex-1 items-center gap-2">
        <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden="true" />
        İsterseniz 2 adımlı girişi açarak hesabınızı daha iyi koruyabilirsiniz. Zorunlu değildir.
      </p>
      <span className="flex gap-2">
        <Button asChild size="sm" variant="outline">
          <Link to="/yonetim/profil">Aç</Link>
        </Button>
        <Button size="sm" variant="ghost" onClick={hide}>
          Gösterme
        </Button>
      </span>
    </div>
  )
}
