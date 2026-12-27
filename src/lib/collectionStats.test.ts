import { describe, expect, it } from 'vitest'
import type { CollectionItem } from '../../shared/schemas'
import { collectionStats } from './collectionStats'

const copy = (over: Partial<CollectionItem>) =>
  ({
    cardId: 'sv09-001',
    setId: 'sv09',
    setName: 'Amigos de Jornada',
    language: 'pt',
    variant: 'normal',
    condition: 'NM',
    quantity: 1,
    category: 'Pokémon',
    types: ['Fogo'],
    rarity: 'Comum',
    illustrator: null,
    ...over,
  }) as CollectionItem

describe('collectionStats', () => {
  it('soma quantidades, mas conta cada carta uma vez no progresso da coleção', () => {
    const s = collectionStats(
      [
        copy({ quantity: 3, condition: 'LP' }),
        copy({ language: 'en', variant: 'reverse' }),
        copy({ cardId: 'sv09-002', types: ['Fogo', 'Água'] }),
        copy({
          cardId: 'base1-1',
          setId: 'base1',
          setName: 'Base',
          types: [],
          category: 'Energia',
        }),
      ],
      new Map([['sv09', 190]]),
    )
    expect(s).toMatchObject({ totalCards: 6, uniqueCards: 3, duplicates: 3 })
    expect(s.sets).toEqual([
      { id: 'sv09', name: 'Amigos de Jornada', owned: 2, total: 190 },
      { id: 'base1', name: 'Base', owned: 1, total: null },
    ])
    expect(s.type.map((t) => [t.value, t.cards])).toEqual([
      ['Fogo', 5],
      ['Água', 1],
      ['Energia', 1],
    ])
    expect(s.condition.map((c) => c.value)).toEqual(['NM', 'LP'])
    expect(s.artist).toEqual([])
  })

  it('coleção vazia', () => {
    expect(collectionStats([], new Map())).toMatchObject({ totalCards: 0, duplicates: 0, sets: [] })
  })
})
