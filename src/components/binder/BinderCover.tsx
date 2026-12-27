import { BookOpen } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { BinderSummary } from '../../../shared/schemas'
import { CardImage } from '@/components/CardImage'
import { BINDER_COLOR_CLASSES } from '@/lib/binderColors'
import { binderOrigin } from '@/lib/binderText'
import { proxied } from '@/lib/images'
import { cn } from '@/lib/utils'

/** Capa do binder nas listas: cor, imagem, nome e progresso. */
export function BinderCover({ binder }: { binder: BinderSummary }) {
  return (
    <Link
      to={`/binders/${binder.id}`}
      className="group relative flex flex-col justify-between gap-4 overflow-hidden rounded-xl border bg-card p-4 pl-5 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* Lombada com a cor do binder. */}
      {binder.color && (
        <span
          aria-hidden
          className={cn(
            'absolute inset-y-0 left-0 w-1.5',
            BINDER_COLOR_CLASSES[binder.color].cover,
          )}
        />
      )}
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md bg-muted">
          {binder.coverImageUrl ? (
            <div className="w-8 -rotate-6 shadow-md transition-transform group-hover:rotate-0">
              <CardImage src={binder.coverImageUrl} alt="" className="rounded-sm" />
            </div>
          ) : binder.set?.logoUrl ? (
            <img
              src={proxied(binder.set.logoUrl)!}
              alt=""
              className="max-h-10 max-w-18 object-contain"
            />
          ) : (
            <BookOpen className="size-5 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate font-semibold">{binder.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {binderOrigin(binder)} · {binder.language.toUpperCase()}
          </p>
        </div>
      </div>

      <BinderProgress binder={binder} />
    </Link>
  )
}

/** Barra com o quanto falta para completar; o binder livre não tem total, só a contagem. */
export function BinderProgress({ binder }: { binder: BinderSummary }) {
  const total = binder.templateSize
  if (!total) {
    return (
      <p className="text-xs text-muted-foreground">
        {binder.filled} {binder.filled === 1 ? 'carta' : 'cartas'}
      </p>
    )
  }
  const pct = Math.round((binder.filled / total) * 100)
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>
          {binder.filled}/{total} cartas
        </span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
