import { ArrowRight, BookOpen, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { POCKETS_PER_PAGE, type BinderSummary } from '../../shared/schemas'
import { BinderCover, BinderProgress } from '@/components/binder/BinderCover'
import { CardImage } from '@/components/CardImage'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useBinder, useBinders } from '@/hooks/useBinders'
import { useCollectionStats } from '@/hooks/useCollectionStats'
import { pageBackground } from '@/lib/binderColors'
import { binderOrigin } from '@/lib/binderText'
import { splitLastBinder } from '@/lib/lastBinder'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/store/ui'

const MAX_BINDERS = 6
const TOP_SETS = 3
const nf = new Intl.NumberFormat('pt-BR')

/** Página inicial de quem está logado, enquanto não há busca: binders e resumo da coleção. */
export function HomeCards({ userId }: { userId: string }) {
  const binders = useBinders()
  const last = useUiStore((s) => s.lastBinder)
  const { featured, opened, others } = splitLastBinder(binders.data?.items ?? [], last, userId)

  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-2">
        {binders.isPending ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : binders.isError ? (
          <ErrorCard message={binders.error.message} onRetry={() => void binders.refetch()} />
        ) : featured ? (
          <FeaturedBinder binder={featured} opened={opened} />
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed p-8 text-center">
            <BookOpen className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Monte o seu primeiro binder: livre, de uma coleção, de um Pokémon ou de um artista.
            </p>
            <Button asChild>
              <Link to="/binders">
                <Plus /> Criar binder
              </Link>
            </Button>
          </div>
        )}
        <StatsSummary />
      </div>

      {others.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Outros binders</h2>
            <Button asChild variant="ghost" size="sm">
              <Link to="/binders">
                Ver todos ({others.length + 1}) <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {others.slice(0, MAX_BINDERS).map((b) => (
              <BinderCover key={b.id} binder={b} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border p-8 text-center">
      <p className="text-sm text-destructive">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  )
}

/** Binder em destaque, com a cor dele no fundo e a capa escolhida (ou uma prévia da primeira página). */
function FeaturedBinder({ binder, opened }: { binder: BinderSummary; opened: boolean }) {
  return (
    <Link
      to={`/binders/${binder.id}`}
      className={cn(
        'group flex items-center gap-4 rounded-xl border bg-linear-to-br p-4 outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring sm:gap-5 sm:p-5',
        pageBackground(binder.color),
      )}
    >
      {binder.coverImageUrl ? (
        <CardImage
          src={binder.coverImageUrl}
          alt=""
          className="w-32 shrink-0 shadow-lg transition-transform group-hover:-rotate-2 sm:w-44"
        />
      ) : (
        <FirstPage binder={binder} />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            {opened ? 'Último acessado' : 'Alterado por último'}
          </p>
          <h2 className="line-clamp-2 text-lg font-bold break-words sm:text-xl">{binder.name}</h2>
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {binderOrigin(binder)} · {binder.language.toUpperCase()}
          </p>
        </div>
        <BinderProgress binder={binder} />
        <span className="inline-flex items-center gap-1 text-sm font-medium">
          Abrir binder
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  )
}

/** Miniatura 3x3 da primeira página; as cartas que faltam aparecem apagadas. */
function FirstPage({ binder }: { binder: BinderSummary }) {
  const detail = useBinder(binder.id).data
  const items = new Map(detail?.slots.map((s) => [s.position, s.item]))

  return (
    <div
      aria-hidden
      className="grid w-32 shrink-0 grid-cols-3 gap-1 rounded-lg border bg-background/60 p-1.5 sm:w-44"
    >
      {Array.from({ length: POCKETS_PER_PAGE }, (_, position) => {
        const item = items.get(position)
        const card = item ?? detail?.template?.[position]
        return card ? (
          <CardImage
            key={position}
            src={card.imageUrl}
            alt=""
            className={cn('rounded-sm', !item && 'opacity-30 grayscale')}
          />
        ) : (
          <div key={position} className="aspect-[63/88] rounded-sm bg-muted" />
        )
      })}
    </div>
  )
}

/** Versão curta da aba Estatísticas. */
function StatsSummary() {
  const { collection, stats } = useCollectionStats()

  if (collection.isPending) return <Skeleton className="h-64 w-full rounded-xl" />
  if (collection.isError) {
    return (
      <ErrorCard message={collection.error.message} onRetry={() => void collection.refetch()} />
    )
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Sua coleção</h2>
        {stats.totalCards > 0 && (
          <Button asChild variant="ghost" size="sm" className="-my-1 -mr-2">
            <Link to="/collection/stats">
              Ver estatísticas <ArrowRight />
            </Link>
          </Button>
        )}
      </div>
      {stats.totalCards === 0 ? (
        <p className="my-auto py-6 text-center text-sm text-muted-foreground">
          Busque uma carta acima e adicione à coleção para ver as suas estatísticas aqui.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-4 gap-2">
            <Stat label="Cartas" value={stats.totalCards} />
            <Stat label="Diferentes" value={stats.uniqueCards} />
            <Stat label="Repetidas" value={stats.duplicates} />
            <Stat label="Coleções" value={stats.sets.length} />
          </dl>
          <ul className="space-y-3">
            {stats.sets.slice(0, TOP_SETS).map((s) => (
              <li key={s.id}>
                <span className="flex justify-between gap-3 text-sm">
                  <span className="truncate">{s.name}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {s.total ? `${s.owned}/${s.total}` : s.owned}
                  </span>
                </span>
                {s.total ? (
                  <span className="mt-1 block h-1.5 rounded-full bg-muted" aria-hidden>
                    <span
                      className="block h-full rounded-full bg-primary"
                      style={{ width: `${Math.min(s.owned / s.total, 1) * 100}%` }}
                    />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums sm:text-2xl">{nf.format(value)}</dd>
    </div>
  )
}
