import {
  CONDITIONS,
  CONDITION_LABELS,
  compareVariants,
  variantLabel,
  type Condition,
} from '../../shared/copies'
import { LANGUAGE_LABELS, type Language } from '../../shared/languages'
import type { CollectionItem } from '../../shared/schemas'
import { typesOf } from './collectionFilters'

export interface StatRow {
  value: string
  label: string
  /** Cartas físicas (soma das quantidades). */
  cards: number
}

export interface SetProgress {
  id: string
  name: string
  /** Cartas diferentes da coleção que o usuário tem (qualquer idioma, variante ou condição). */
  owned: number
  /** Total de cartas da coleção, com as secretas; null se desconhecido. */
  total: number | null
}

/** Soma as quantidades por valor (uma carta de dois tipos conta nos dois), da maior para a menor. */
function countBy(
  items: CollectionItem[],
  valuesOf: (i: CollectionItem) => (string | null)[],
  label: (value: string) => string = (v) => v,
): StatRow[] {
  const counts = new Map<string, number>()
  for (const i of items) {
    for (const v of valuesOf(i)) if (v) counts.set(v, (counts.get(v) ?? 0) + i.quantity)
  }
  return [...counts]
    .map(([value, cards]) => ({ value, label: label(value), cards }))
    .sort((a, b) => b.cards - a.cards || a.label.localeCompare(b.label, 'pt'))
}

export function collectionStats(items: CollectionItem[], setTotals: Map<string, number | null>) {
  const sets = new Map<string, { name: string; cards: Set<string> }>()
  for (const i of items) {
    if (!i.setId) continue
    const set = sets.get(i.setId) ?? { name: i.setName ?? i.setId, cards: new Set<string>() }
    set.cards.add(i.cardId)
    sets.set(i.setId, set)
  }
  const totalCards = items.reduce((sum, i) => sum + i.quantity, 0)
  const uniqueCards = new Set(items.map((i) => i.cardId)).size

  return {
    totalCards,
    uniqueCards,
    /** Além da primeira de cada carta, contando outros idiomas e variantes. */
    duplicates: totalCards - uniqueCards,
    sets: [...sets]
      .map(([id, s]): SetProgress => ({
        id,
        name: s.name,
        owned: s.cards.size,
        total: setTotals.get(id) ?? null,
      }))
      .sort((a, b) => b.owned - a.owned || a.name.localeCompare(b.name, 'pt')),
    type: countBy(items, typesOf),
    rarity: countBy(items, (i) => [i.rarity]),
    lang: countBy(
      items,
      (i) => [i.language],
      (v) => LANGUAGE_LABELS[v as Language],
    ),
    artist: countBy(items, (i) => [i.illustrator]),
    // Estas têm ordem própria: da variante mais comum e da melhor condição em diante.
    variant: countBy(items, (i) => [i.variant], variantLabel).sort((a, b) =>
      compareVariants(a.value, b.value),
    ),
    condition: countBy(
      items,
      (i) => [i.condition],
      (v) => `${v} · ${CONDITION_LABELS[v as Condition]}`,
    ).sort(
      (a, b) => CONDITIONS.indexOf(a.value as Condition) - CONDITIONS.indexOf(b.value as Condition),
    ),
  }
}
