import { Clock, Mail, MapPin, MessageCircle, Phone } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { IconCircle } from '@/components/IconCircle'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { site } from '@/config/site'
import { mapsUrl } from '@/lib/maps'
import { ContactForm } from './ContactForm'
import { PageHero } from './PageHero'

function ContactRow({ icon, title, children }: { icon: typeof Phone; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="flex items-start gap-4">
        <IconCircle icon={icon} />
        <div className="min-w-0 text-sm">
          <h2 className="font-display text-base font-semibold">{title}</h2>
          <div className="mt-1 text-muted-foreground">{children}</div>
        </div>
      </CardContent>
    </Card>
  )
}

export function Contact() {
  const tel = `tel:${site.phone.replace(/\s/g, '')}`
  return (
    <section className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
      <PageHero
        eyebrow="Bize ulaşın"
        title="İletişim"
        intro="Sorularınız için bize telefonla, WhatsApp ile, e-posta ile ya da aşağıdaki formla ulaşabilirsiniz."
      />

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <ContactRow icon={Phone} title="Telefon">
          <a href={tel} className="font-medium text-foreground hover:underline">
            {site.phone}
          </a>
        </ContactRow>
        <ContactRow icon={MessageCircle} title="WhatsApp">
          <a
            href={`https://wa.me/${site.whatsapp}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground hover:underline"
          >
            WhatsApp ile yazın
          </a>
        </ContactRow>
        <ContactRow icon={Mail} title="E-posta">
          <a href={`mailto:${site.email}`} className="font-medium text-foreground hover:underline">
            {site.email}
          </a>
        </ContactRow>
        <ContactRow icon={Clock} title="Çalışma saatleri">
          {site.workingHours}
        </ContactRow>
        <div className="sm:col-span-2">
          <ContactRow icon={MapPin} title="Adres">
            <p>{site.address}</p>
            <a
              href={mapsUrl(site.address)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block font-medium text-primary underline-offset-4 hover:underline"
            >
              Haritada aç
            </a>
          </ContactRow>
        </div>
      </div>

      <div className="glass-strong mt-10 max-w-2xl rounded-3xl p-6 sm:p-8">
        <ContactForm />
      </div>

      <div className="mt-10">
        <Button asChild size="lg" className="h-11 rounded-full px-6 text-base">
          <Link to="/teklif-al">Teklif Al</Link>
        </Button>
      </div>
    </section>
  )
}
