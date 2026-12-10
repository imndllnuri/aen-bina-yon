import { CreditCard, FileText, Landmark, ShieldCheck, Wallet, Wrench, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { IconCircle } from '@/components/IconCircle'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { site } from '@/config/site'
import { services } from './services-data'

const photo = (file: string) => `${import.meta.env.BASE_URL}images/${file}`

export function Home() {
  // What the page offers follows the card switch: no word about card payment where there is none.
  const quickActions: { to: string; label: string; icon: LucideIcon }[] = [
    site.onlinePayment ? { to: '/odeme', label: 'Aidat Öde', icon: CreditCard } : { to: '/borclarim', label: 'Borcunu Gör', icon: Wallet },
    { to: '/havale-bildirimi', label: 'Havale Bildir', icon: Landmark },
    { to: '/taleplerim', label: 'Arıza Bildir', icon: Wrench },
    { to: '/teklif-al', label: 'Teklif Al', icon: FileText },
  ]
  const steps = [
    { title: 'Giriş yap', text: 'Yönetimin gönderdiği davetle şifrenizi belirleyin.' },
    { title: 'Borcunu gör', text: 'Güncel borç, geçmiş ödemeler ve ekstre tek ekranda.' },
    site.onlinePayment
      ? { title: 'Güvenle öde', text: 'Kartla ya da havale bildirimiyle ödeyin, makbuzunuzu indirin.' }
      : { title: 'Havale ile öde', text: 'Havale ya da EFT yapın, dekontu yükleyin; onaylanınca makbuzunuzu indirin.' },
  ]
  const chips = [site.onlinePayment ? 'Online ödeme' : 'Online borç takibi', '7/24 erişim', 'KVKK uyumlu']

  return (
    <>
      {/* Hero: the text on the left, the two building photos as a framed collage with a glass note on the right */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-10 pb-12 sm:pt-16 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-gold uppercase">Bina Yönetim ve Danışmanlık</p>
          <h1 className="mt-3 max-w-2xl text-4xl leading-tight font-bold sm:text-5xl">{site.slogan}</h1>
          <p className="mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">
            Aidat, duyuru ve talepler tek çatı altında. Sakinler için kolay, yönetim için düzenli.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-11 rounded-full px-6 text-base">
              <Link to="/giris">Online İşlemler</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="glass h-11 rounded-full px-6 text-base">
              <Link to="/teklif-al">Teklif Al</Link>
            </Button>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {chips.map((chip) => (
              <li key={chip} className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-gold" aria-hidden="true" /> {chip}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto w-full max-w-lg pb-10 lg:pb-14">
          <img
            src={photo('building-sunset.jpg')}
            alt="Gün batımında modern cam cepheli binalar"
            width={540}
            height={360}
            className="aspect-[3/2] w-full rounded-3xl object-cover shadow-xl ring-1 ring-white/40"
          />
          <img
            src={photo('building-green.jpg')}
            alt="Balkonları bitkilerle kaplı yeşil bir bina"
            width={365}
            height={547}
            loading="lazy"
            className="absolute -bottom-2 -left-4 hidden aspect-[2/3] w-32 rounded-2xl object-cover shadow-xl ring-4 ring-background sm:block lg:w-40"
          />
          <div className="glass absolute right-3 -bottom-4 max-w-[15rem] rounded-2xl p-4 sm:right-6">
            <p className="font-display text-sm font-semibold">Şeffaf yönetim</p>
            <p className="mt-1 text-xs text-muted-foreground">Borç, makbuz ve duyurular 7/24 cebinizde.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="hizli-islemler" className="mx-auto max-w-6xl px-4">
        <h2 id="hizli-islemler" className="sr-only">
          Hızlı işlemler
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {quickActions.map((action) => (
            <Link
              key={action.to}
              to={action.to}
              className="glass flex items-center gap-3 rounded-2xl p-4 outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <IconCircle icon={action.icon} />
              <span className="text-sm font-semibold">{action.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="hizmetler" className="mx-auto max-w-6xl px-4 py-16">
        <p className="text-xs font-semibold tracking-[0.14em] text-gold uppercase">Neler yapıyoruz</p>
        <h2 id="hizmetler" className="mt-2 text-2xl font-bold sm:text-3xl">
          Hizmetlerimiz
        </h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => (
            <Card key={service.title} className="transition-transform hover:-translate-y-0.5">
              <CardHeader>
                <IconCircle icon={service.icon} />
                <CardTitle className="mt-2 text-base">{service.title}</CardTitle>
                <CardDescription>{service.text}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="nasil-calisir" className="mx-auto max-w-6xl px-4 pb-16">
        <div className="glass rounded-3xl px-6 py-10 sm:px-10">
          <h2 id="nasil-calisir" className="text-2xl font-bold sm:text-3xl">
            Nasıl çalışır?
          </h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary font-display font-bold text-primary-foreground">
                  {index + 1}
                </span>
                <div>
                  <h3 className="font-semibold">{step.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-brand-deep text-brand-foreground">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-12 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-bold sm:text-2xl">Binanız için ücretsiz teklif alın</h2>
          <Button asChild size="lg" className="h-11 rounded-full bg-highlight px-6 text-base text-highlight-foreground hover:bg-highlight/90">
            <Link to="/teklif-al">Teklif Al</Link>
          </Button>
        </div>
      </section>
    </>
  )
}
