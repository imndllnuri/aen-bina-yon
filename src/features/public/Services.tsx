import { Check } from 'lucide-react'
import { Link } from 'react-router'
import { IconCircle } from '@/components/IconCircle'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { OfferBand, PageHero } from './PageHero'
import { services } from './services-data'

export function Services() {
  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <PageHero
        eyebrow="Neler yapıyoruz"
        title="Hizmetlerimiz"
        intro="Bina ve site yönetiminin tüm işlerini tek çatı altında topluyoruz. Sakinler için kolay, yönetim için düzenli."
        photo={{ file: 'building-green.jpg', alt: 'Balkonları bitkilerle kaplı yeşil bir bina', width: 365, height: 547 }}
      />

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {services.map((service) => (
          <Card key={service.title} className="transition-transform hover:-translate-y-0.5">
            <CardHeader>
              <IconCircle icon={service.icon} />
              <CardTitle className="mt-2 text-base">{service.title}</CardTitle>
              <CardDescription>{service.text}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-2 text-sm">
                {service.points.map((point) => (
                  <li key={point} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              <Link to={`/hizmetler/${service.slug}`} className="inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline" aria-label={`${service.title}: ayrıntılar`}>
                Ayrıntılar →
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>

      <OfferBand>
        <Button asChild size="lg" className="h-11 rounded-full bg-highlight px-6 text-base text-highlight-foreground hover:bg-highlight/90">
          <Link to="/teklif-al">Teklif Al</Link>
        </Button>
      </OfferBand>
    </section>
  )
}
