import { ArrowLeft, Check } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { IconCircle } from '@/components/IconCircle'
import { Button } from '@/components/ui/button'
import { NotFound } from '@/features/NotFound'
import { OfferBand } from './PageHero'
import { services } from './services-data'

/** One page for one service (/hizmetler/<slug>). An address that no service has shows the normal "not found" page. */
export function ServiceDetail() {
  const { slug } = useParams()
  const service = services.find((s) => s.slug === slug)
  if (!service) return <NotFound />
  const others = services.filter((s) => s.slug !== service.slug)

  return (
    <section className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
      <Link to="/hizmetler" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Tüm hizmetler
      </Link>
      <p className="mt-6 text-xs font-semibold tracking-[0.14em] text-gold uppercase">Hizmet</p>
      <div className="mt-2 flex items-center gap-4">
        <IconCircle icon={service.icon} />
        <h1 className="text-3xl font-bold sm:text-4xl">{service.title}</h1>
      </div>
      <p className="mt-3 text-lg text-muted-foreground">{service.text}</p>

      <div className="glass-strong mt-8 rounded-3xl p-6 sm:p-8">
        <div className="space-y-4 leading-relaxed">
          {service.details.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>

        <h2 className="mt-8 font-display text-lg font-semibold">Neler dahil?</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {service.points.map((point) => (
            <li key={point} className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </div>

      <OfferBand>
        <Button asChild size="lg" className="h-11 rounded-full bg-highlight px-6 text-base text-highlight-foreground hover:bg-highlight/90">
          <Link to="/teklif-al">Teklif Al</Link>
        </Button>
      </OfferBand>

      <h2 className="mt-10 font-display text-lg font-semibold">Diğer hizmetler</h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {others.map((other) => (
          <li key={other.slug}>
            <Link to={`/hizmetler/${other.slug}`} className="glass block rounded-xl p-3 text-sm font-medium transition-transform hover:-translate-y-0.5">
              {other.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
