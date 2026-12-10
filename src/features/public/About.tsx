import { Eye, Handshake, ListChecks, Smartphone } from 'lucide-react'
import { Link } from 'react-router'
import { IconCircle } from '@/components/IconCircle'
import { Button } from '@/components/ui/button'
import { site } from '@/config/site'
import { OfferBand, PageHero } from './PageHero'
import { publicPhoto } from './photos'

// Hakkımızda: who the company is and how it works. Only what the service really does; no invented figures or history.
const values = [
  { icon: Eye, title: 'Şeffaflık', text: 'Her sakin kendi borcunu, ödemesini ve makbuzunu görür. Tahsilat ve borç raporları tek tıkla hazırdır.' },
  { icon: ListChecks, title: 'Düzen', text: 'Aidat planları, toplu borçlandırma, gecikme tazminatı ve kapıcı bordrosu tek sistemde, kayıtlı ve izlenebilir.' },
  { icon: Smartphone, title: 'Erişilebilirlik', text: 'Sakinler 7/24 telefonundan borcunu görür, havale bildirir, arıza bildirir; hatırlatmalar kendiliğinden gelir.' },
  { icon: Handshake, title: 'Danışmanlık', text: 'Kat Mülkiyeti Kanunu, genel kurul ve işletme projesi konularında yönetim kurullarına destek oluruz.' },
]

export function About() {
  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <PageHero
        eyebrow="Hakkımızda"
        title={site.name}
        intro="Apartman ve sitelerin günlük yönetimini, aidat ve tahsilat takibini ve sakinlerle iletişimini üstleniyoruz. Hedefimiz, yönetimi her sakin için anlaşılır ve her yönetici için kolay hale getirmek."
        photo={{ file: 'building-sunset.jpg', alt: 'Gün batımında modern cam cepheli binalar', width: 540, height: 360 }}
      />

      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        {values.map((value) => (
          <div key={value.title} className="glass flex gap-4 rounded-2xl p-5">
            <IconCircle icon={value.icon} />
            <div>
              <h2 className="font-display text-base font-semibold">{value.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{value.text}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-12 grid items-center gap-8 lg:grid-cols-[1fr_1.4fr]">
        <img
          src={publicPhoto('building-green.jpg')}
          alt="Balkonları bitkilerle kaplı yeşil bir bina"
          width={365}
          height={547}
          loading="lazy"
          className="mx-auto aspect-[4/5] w-full max-w-sm rounded-3xl object-cover shadow-xl ring-1 ring-white/40"
        />
        <div className="glass-strong rounded-3xl p-6 sm:p-8">
          <h2 className="font-display text-xl font-semibold">Nasıl çalışıyoruz?</h2>
          <ul className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
            <li>Binanızı tanıyarak başlarız: bloklar, bağımsız bölümler, arsa payları, kat malikleri ve kiracılar sisteme eksiksiz girilir.</li>
            <li>Aidat ve giderler karar defterinize uygun planlanır; her ay borçlar otomatik oluşturulur, ödemeler anında işlenir.</li>
            <li>Sakinler her şeyi kendi panelinden izler; yönetim kurulu raporları ve hazirun cetvelini istediği an alır.</li>
            <li>Kapıcı ve personelin bordrosu, sözleşme tarihleri ve hatırlatmalar sizin yerinize takip edilir.</li>
          </ul>
          <Button asChild className="mt-6 rounded-full">
            <Link to="/hizmetler">Hizmetlerimizi inceleyin</Link>
          </Button>
        </div>
      </div>

      <OfferBand>
        <Button asChild size="lg" className="h-11 rounded-full bg-highlight px-6 text-base text-highlight-foreground hover:bg-highlight/90">
          <Link to="/teklif-al">Teklif Al</Link>
        </Button>
      </OfferBand>
    </section>
  )
}
