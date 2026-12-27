import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CollectionTabs } from '@/components/CollectionTabs'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useSets } from '@/hooks/useBinders'
import { useCollection } from '@/hooks/useCollection'
import type { FILTER_KEYS } from '@/lib/collectionFilters'
import { collectionStats, type StatRow } from '@/lib/collectionStats'

const TOP = 8
const nf = new Intl.NumberFormat('pt-BR')

export function StatsPage() {
  const collection = useCollection()
  const sets = useSets()
  const stats = useMemo(
    () =>
      collectionStats(
        collection.data?.items ?? [],
        new Map(sets.data?.items.map((s) => [s.id, s.cardCount])),
      ),
    [collection.data, sets.data],
  )

  return (
    <div className="space-y-5">
      <CollectionTabs />
      <h1 className="text-2xl font-bold">Estatísticas</h1>
      {collection.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : collection.isError ? (
        <div className="space-y-3 py-16 text-center">
          <p className="text-sm text-destructive">{collection.error.message}</p>
          <Button variant="outline" onClick={() => collection.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : stats.totalCards === 0 ? (
        <div className="space-y-4 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            As estatísticas aparecem quando você adicionar cartas à coleção.
          </p>
          <Button asChild>
            <Link to="/">Buscar cartas</Link>
          </Button>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Cartas" value={stats.totalCards} />
            <Tile label="Diferentes" value={stats.uniqueCards} />
            <Tile label="Repetidas" value={stats.duplicates} />
            <Tile label="Coleções" value={stats.sets.length} />
          </dl>
          <div className="grid items-start gap-3 md:grid-cols-2">
            <Breakdown
              title="Progresso por coleção"
              note="Cartas diferentes que você tem, sobre o total com as secretas."
              filter="set"
              rows={stats.sets.map((s) => ({
                value: s.id,
                label: s.name,
                text: s.total ? `${s.owned}/${s.total}` : String(s.owned),
                // Sem o total (ou com o total do TCGdex menor que a lista), a barra não inventa.
                share: s.total ? Math.min(s.owned / s.total, 1) : 0,
              }))}
            />
            <Breakdown title="Tipo" filter="type" rows={shares(stats.type)} />
            <Breakdown title="Raridade" filter="rarity" rows={shares(stats.rarity)} />
            <Breakdown title="Variante" filter="variant" rows={shares(stats.variant)} />
            <Breakdown title="Artista" filter="artist" rows={shares(stats.artist)} />
            <Breakdown title="Condição" filter="condition" rows={shares(stats.condition)} />
            <Breakdown title="Idioma" filter="lang" rows={shares(stats.lang)} />
          </div>
        </>
      )}
    </div>
  )
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse rounded-xl border bg-card p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold">{nf.format(value)}</dd>
    </div>
  )
}

interface BarRow {
  value: string
  label: string
  text: string
  /** Comprimento da barra, de 0 a 1. */
  share: number
}

/** Barras proporcionais à maior do grupo. */
function shares(rows: StatRow[]): BarRow[] {
  const max = Math.max(...rows.map((r) => r.cards))
  return rows.map((r) => ({
    value: r.value,
    label: r.label,
    text: nf.format(r.cards),
    share: r.cards / max,
  }))
}

/** Barras de um critério; cada linha abre a coleção com aquele filtro. */
function Breakdown(props: {
  title: string
  note?: string
  filter: (typeof FILTER_KEYS)[number]
  rows: BarRow[]
}) {
  const [all, setAll] = useState(false)
  if (props.rows.length === 0) return null
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="font-semibold">{props.title}</h2>
      {props.note && <p className="text-xs text-muted-foreground">{props.note}</p>}
      <ul className="mt-2">
        {(all ? props.rows : props.rows.slice(0, TOP)).map((r) => (
          <li key={r.value}>
            <Link
              to={`/collection?${new URLSearchParams({ [props.filter]: r.value })}`}
              title={`Ver na coleção: ${r.label}`}
              className="-mx-2 block rounded-md px-2 py-1.5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex justify-between gap-3 text-sm">
                <span className="truncate">{r.label}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">{r.text}</span>
              </span>
              <span className="mt-1 block h-1.5 rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${r.share * 100}%` }}
                />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {props.rows.length > TOP && (
        <Button variant="ghost" size="sm" className="mt-1" onClick={() => setAll((v) => !v)}>
          {all ? 'Mostrar menos' : `Ver todos (${props.rows.length})`}
        </Button>
      )}
    </section>
  )
}
