import { sameCardNumber, type CardNumber } from '../../shared/cardNumber.js'
import type { Language } from '../../shared/languages.js'
import type { NumberedCard } from '../../shared/schemas.js'
import { mapLimit } from '../concurrency.js'
import { AppError } from '../errors.js'
import type { CardsProvider } from './tcgdex.js'

const SET_CONCURRENCY = 8

/** Coleções do Pokémon TCG Pocket (A1, B2a, P-A…): só existem no celular, não há carta impressa. */
const DIGITAL_SET = /^(P-)?[A-Z]\d*[a-z]?$/

/**
 * Cartas com o número impresso. O total aponta a coleção, mas algumas têm o mesmo total (102 é da
 * Base e da HS Triumphant): aí volta uma carta de cada, da coleção mais nova para a mais antiga.
 */
export async function findByNumber(
  cards: CardsProvider,
  lang: Language,
  { number, total, setId }: CardNumber,
): Promise<NumberedCard[]> {
  const sets = (await cards.listSets({ lang })).filter(
    (s) => !DIGITAL_SET.test(s.id) && (setId ? s.id === setId : s.officialCount === total),
  )
  const found = await mapLimit(sets, SET_CONCURRENCY, async ({ id, name, symbolUrl }) => {
    try {
      const set = await cards.getSet({ lang, id })
      return set.cards
        .filter((c) => sameCardNumber(c.localId, number))
        .map((c) => ({ ...c, set: { id, name, symbolUrl } }))
    } catch (err) {
      // Coleção listada mas ainda sem página no TCGdex: as outras continuam valendo.
      if (err instanceof AppError && err.status === 404) return []
      throw err
    }
  })
  return found.flat()
}
