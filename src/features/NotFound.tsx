import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

export function NotFound() {
  return (
    <section className="glass mx-auto my-16 flex max-w-2xl flex-col items-start gap-4 rounded-3xl px-6 py-12 sm:px-10">
      <p className="font-display text-6xl font-bold text-gold">404</p>
      <h1 className="text-2xl font-bold">Sayfa bulunamadı</h1>
      <p className="text-muted-foreground">Aradığınız sayfa taşınmış ya da hiç var olmamış olabilir.</p>
      <Button asChild className="rounded-full">
        <Link to="/">Ana sayfaya dön</Link>
      </Button>
    </section>
  )
}
