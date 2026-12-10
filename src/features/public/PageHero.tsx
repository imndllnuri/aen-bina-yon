import type { ReactNode } from 'react'
import { publicPhoto } from './photos'

/**
 * The top of every inner public page (glass theme): a small gold label, the heading, an intro, and on wide screens an
 * optional framed photo on the right.
 */
export function PageHero({
  eyebrow,
  title,
  intro,
  photo,
  children,
}: {
  eyebrow: string
  title: string
  intro?: ReactNode
  photo?: { file: string; alt: string; width: number; height: number }
  children?: ReactNode
}) {
  return (
    <header className={photo ? 'grid items-center gap-8 lg:grid-cols-[1.4fr_1fr]' : undefined}>
      <div>
        <p className="text-xs font-semibold tracking-[0.14em] text-gold uppercase">{eyebrow}</p>
        <h1 className="mt-2 text-3xl leading-tight font-bold sm:text-4xl">{title}</h1>
        {intro && <p className="mt-3 max-w-2xl text-base text-muted-foreground sm:text-lg">{intro}</p>}
        {children}
      </div>
      {photo && (
        <img
          src={publicPhoto(photo.file)}
          alt={photo.alt}
          width={photo.width}
          height={photo.height}
          className="hidden aspect-[3/2] w-full rounded-3xl object-cover shadow-xl ring-1 ring-white/40 lg:block"
        />
      )}
    </header>
  )
}

/** The "free offer" band at the end of a public page: navy with a gold button. */
export function OfferBand({ children }: { children: ReactNode }) {
  return (
    <div className="mt-12 flex flex-col items-start gap-4 rounded-3xl bg-brand-deep p-6 text-brand-foreground sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <p className="font-display text-lg font-semibold sm:text-xl">Binanız için ücretsiz teklif alın</p>
      {children}
    </div>
  )
}
