import { useMemo } from 'react'
import { useSets } from '@/hooks/useBinders'
import { useCollection } from '@/hooks/useCollection'
import { collectionStats } from '@/lib/collectionStats'

/** Estatísticas da coleção inteira, calculadas no navegador. */
export function useCollectionStats() {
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
  return { collection, stats }
}
