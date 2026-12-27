import { useMemo } from 'react'
import { ScanLine, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CardTile, CardTileSkeleton } from '@/components/CardTile'
import { HomeCards } from '@/components/HomeCards'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/hooks/useAuth'
import { useCardSearch } from '@/hooks/useCards'
import { useCollection } from '@/hooks/useCollection'
import { useWishlist } from '@/hooks/useWishlist'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { LANGUAGE_LABELS } from '../../shared/languages'
import { useUiStore } from '@/store/ui'

export function SearchPage() {
  const searchQuery = useUiStore((s) => s.searchQuery)
  const setSearchQuery = useUiStore((s) => s.setSearchQuery)
  const page = useUiStore((s) => s.searchPage)
  const setPage = useUiStore((s) => s.setSearchPage)
  const languageLabel = LANGUAGE_LABELS[useUiStore((s) => s.language)].toLowerCase()

  const { user, isLoading: authLoading } = useAuth()
  const debounced = useDebouncedValue(searchQuery.trim(), 400)
  const active = debounced.length >= 2

  const search = useCardSearch(debounced, page)
  const collection = useCollection()
  const wishlist = useWishlist()
  const wishedIds = useMemo(
    () => new Set(wishlist.data?.items.map((w) => w.cardId)),
    [wishlist.data],
  )

  // Soma todas as cópias (variantes e condições) da carta no idioma da busca.
  const language = useUiStore((s) => s.language)
  const ownedById = useMemo(() => {
    const owned = new Map<string, number>()
    for (const i of collection.data?.items ?? []) {
      if (i.language !== language) continue
      owned.set(i.cardId, (owned.get(i.cardId) ?? 0) + i.quantity)
    }
    return owned
  }, [collection.data, language])

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar carta por nome (ex.: Pikachu)"
            className="h-11 pl-9"
            aria-label="Buscar carta por nome"
          />
        </div>
        <Button asChild variant="outline" className="h-11">
          <Link to="/scan" aria-label="Escanear carta">
            <ScanLine /> <span className="hidden sm:inline">Escanear</span>
          </Link>
        </Button>
      </div>

      {!active && user ? (
        <HomeCards userId={user.id} />
      ) : !active && authLoading ? null : !active ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          Digite pelo menos 2 letras para buscar cartas em {languageLabel}.
        </p>
      ) : search.isPending ? (
        <Grid>
          {Array.from({ length: 10 }, (_, i) => (
            <CardTileSkeleton key={i} />
          ))}
        </Grid>
      ) : search.isError ? (
        <div className="space-y-3 py-16 text-center">
          <p className="text-sm text-destructive">{search.error.message}</p>
          <Button variant="outline" onClick={() => search.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : search.data.items.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          Nenhuma carta encontrada para “{debounced}”. Nem toda coleção existe em {languageLabel}.
        </p>
      ) : (
        <>
          <div className={search.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            <Grid>
              {search.data.items.map((card) => (
                <CardTile
                  key={card.id}
                  card={card}
                  owned={ownedById.get(card.id)}
                  wished={wishedIds.has(card.id)}
                />
              ))}
            </Grid>
          </div>
          <div className="flex items-center justify-center gap-4">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span className="text-sm text-muted-foreground">Página {page}</span>
            <Button
              variant="outline"
              disabled={!search.data.hasMore || search.isPlaceholderData}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

function Grid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {children}
    </div>
  )
}
