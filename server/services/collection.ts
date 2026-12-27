import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { categoryInPortuguese, typeInPortuguese } from '../../shared/cardTypes.js'
import type { Condition, Variant } from '../../shared/copies.js'
import type { Language } from '../../shared/languages.js'
import { MAX_QUANTITY } from '../../shared/schemas.js'
import type {
  CardDetail,
  CollectionItem,
  CollectionResponse,
  ImportMode,
} from '../../shared/schemas.js'
import type { Db } from '../db/client.js'
import { binderSlots, collectionItems, type CollectionItemRow } from '../db/schema.js'
import { AppError } from '../errors.js'

export interface CardSnapshot {
  cardId: string
  language: Language
  name: string
  imageUrl: string | null
  setId: string | null
  setName: string | null
  localId: string | null
  rarity: string | null
  category: string | null
  types: string[] | null
  illustrator: string | null
}

/** Snapshot gravado na coleção; sempre a partir do TCGdex (servidor), nunca do cliente. */
export function snapshotOf(card: CardDetail, language: Language): CardSnapshot {
  return {
    cardId: card.id,
    language,
    name: card.name,
    imageUrl: card.imageUrl,
    setId: card.set.id,
    setName: card.set.name,
    localId: card.localId,
    rarity: card.rarity,
    ...detailsOf(card),
  }
}

/** O snapshot de uma cópia já gravada (outra cópia da mesma carta não precisa do TCGdex). */
export function snapshotOfRow(r: CollectionItemRow): CardSnapshot {
  return {
    cardId: r.cardId,
    language: r.language as Language,
    name: r.name,
    imageUrl: r.imageUrl,
    setId: r.setId,
    setName: r.setName,
    localId: r.localId,
    rarity: r.rarity,
    category: r.category,
    types: r.types,
    illustrator: r.illustrator,
  }
}

/** Categoria e tipos em português, para o filtro juntar cartas de idiomas diferentes. */
export function detailsOf(card: CardDetail) {
  return {
    category: card.category ? categoryInPortuguese(card.category) : null,
    types: card.types.map(typeInPortuguese),
    illustrator: card.illustrator,
  }
}

/** Identifica uma cópia dentro da coleção de um usuário. */
export const copyKey = (c: {
  cardId: string
  language: string
  variant: string
  condition: string
}) => [c.cardId, c.language, c.variant, c.condition].join('|')

/** Sem variante pedida, vale a primeira em que a carta foi impressa. */
export function resolveVariant(card: CardDetail, requested: Variant | undefined): Variant {
  const variant = requested ?? card.variants[0]!
  if (!card.variants.includes(variant)) {
    throw new AppError(
      400,
      'VARIANT_NOT_AVAILABLE',
      `${card.name} não foi impressa nessa variante.`,
    )
  }
  return variant
}

/** Em quantos binders distintos o item aparece (subconsulta correlacionada). */
export const binderCountSql = sql<number>`(
  select count(distinct ${binderSlots.binderId}) from ${binderSlots}
  where ${binderSlots.collectionItemId} = ${collectionItems.id}
)`.mapWith(Number)

// Mapeamento explícito: o user_id nunca sai na resposta da API.
export function toItem(r: CollectionItemRow, binderCount: number): CollectionItem {
  return {
    id: r.id,
    cardId: r.cardId,
    language: r.language as Language,
    variant: r.variant,
    condition: r.condition,
    quantity: r.quantity,
    name: r.name,
    imageUrl: r.imageUrl,
    setId: r.setId,
    setName: r.setName,
    localId: r.localId,
    rarity: r.rarity,
    category: r.category,
    types: r.types,
    illustrator: r.illustrator,
    binderCount,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

/** Toda operação é escopada por `userId`: um usuário nunca enxerga nem altera itens de outro. */
export function createCollectionService(db: Db) {
  const byId = (userId: string, id: number) =>
    and(eq(collectionItems.id, id), eq(collectionItems.userId, userId))

  async function withBinderCount(row: CollectionItemRow) {
    const [r] = await db
      .select({ binderCount: binderCountSql })
      .from(collectionItems)
      .where(eq(collectionItems.id, row.id))
    return toItem(row, r?.binderCount ?? 0)
  }

  /** Insere a cópia; se ela já existir, soma (`add`) ou troca (`set`) a quantidade. */
  function upsert(
    userId: string,
    card: CardSnapshot,
    copy: { variant: Variant; condition: Condition },
    quantity: number,
    mode: ImportMode,
  ) {
    return db
      .insert(collectionItems)
      .values({ ...card, ...copy, userId, quantity: Math.min(quantity, MAX_QUANTITY) })
      .onConflictDoUpdate({
        target: [
          collectionItems.userId,
          collectionItems.cardId,
          collectionItems.language,
          collectionItems.variant,
          collectionItems.condition,
        ],
        set: {
          quantity:
            mode === 'add'
              ? sql`min(${collectionItems.quantity} + ${quantity}, ${MAX_QUANTITY})`
              : sql`min(${quantity}, ${MAX_QUANTITY})`,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        },
      })
      .returning()
  }

  return {
    /** Sem idioma, todas as cópias (a coleção mistura idiomas; o filtro é na tela). */
    async list(userId: string, language?: Language): Promise<CollectionResponse> {
      const rows = await db
        .select({ row: collectionItems, binderCount: binderCountSql })
        .from(collectionItems)
        .where(
          and(
            eq(collectionItems.userId, userId),
            language ? eq(collectionItems.language, language) : undefined,
          ),
        )
        .orderBy(desc(collectionItems.updatedAt), desc(collectionItems.id))

      const items = rows.map((r) => toItem(r.row, r.binderCount))
      return {
        items,
        totals: {
          uniqueCards: new Set(items.map((i) => i.cardId)).size,
          totalCards: items.reduce((sum, i) => sum + i.quantity, 0),
        },
      }
    },

    async get(userId: string, id: number) {
      const [row] = await db.select().from(collectionItems).where(byId(userId, id))
      return row ?? null
    },

    /** Cópias sem categoria/tipos (de antes da Sprint 6), para completar aos poucos. */
    async incomplete(userId: string, limit: number) {
      const rows = await db
        .select({
          id: collectionItems.id,
          cardId: collectionItems.cardId,
          language: collectionItems.language,
        })
        .from(collectionItems)
        .where(and(eq(collectionItems.userId, userId), isNull(collectionItems.types)))
        .limit(limit + 1)
      return { rows: rows.slice(0, limit), more: rows.length > limit }
    },

    async setDetails(
      id: number,
      details: { category: string | null; types: string[]; illustrator?: string | null },
    ) {
      await db.update(collectionItems).set(details).where(eq(collectionItems.id, id))
    },

    /** A cópia como a API devolve (com binderCount). */
    async item(userId: string, id: number) {
      const row = await this.get(userId, id)
      return row ? withBinderCount(row) : null
    },

    /** Insere a cópia ou soma a quantidade se ela já estiver na coleção (atômico). */
    async add(
      userId: string,
      card: CardSnapshot,
      copy: { variant: Variant; condition: Condition },
      quantity: number,
    ) {
      const [row] = await upsert(userId, card, copy, quantity, 'add')
      return withBinderCount(row!)
    },

    /** As cópias que o usuário tem destas cartas, por `copyKey`. */
    async copiesOf(userId: string, cardIds: string[]) {
      const rows = await db
        .select()
        .from(collectionItems)
        .where(and(eq(collectionItems.userId, userId), inArray(collectionItems.cardId, cardIds)))
      return new Map(rows.map((r) => [copyKey(r), r]))
    },

    /** Grava várias cópias de uma vez (tudo ou nada). */
    async importCopies(
      userId: string,
      copies: { card: CardSnapshot; variant: Variant; condition: Condition; quantity: number }[],
      mode: ImportMode,
    ) {
      const [first, ...rest] = copies.map(({ card, variant, condition, quantity }) =>
        upsert(userId, card, { variant, condition }, quantity, mode),
      )
      if (first) await db.batch([first, ...rest])
    },

    /**
     * Muda quantidade, variante e/ou condição de uma cópia. Se a mudança cair numa cópia que
     * já existe (mesma carta, idioma, variante e condição), as duas viram uma só: as
     * quantidades somam e os bolsos de binder passam para a cópia que fica.
     * Retorna null se a cópia não é do usuário.
     */
    async update(
      userId: string,
      id: number,
      patch: { quantity?: number; variant?: Variant; condition?: Condition },
    ) {
      return db
        .transaction(async (tx) => {
          const [item] = await tx.select().from(collectionItems).where(byId(userId, id))
          if (!item) return null

          const variant = patch.variant ?? item.variant
          const condition = patch.condition ?? item.condition
          const quantity = patch.quantity ?? item.quantity

          const [twin] = await tx
            .select()
            .from(collectionItems)
            .where(
              and(
                eq(collectionItems.userId, userId),
                eq(collectionItems.cardId, item.cardId),
                eq(collectionItems.language, item.language),
                eq(collectionItems.variant, variant),
                eq(collectionItems.condition, condition),
              ),
            )

          if (twin && twin.id !== item.id) {
            // Os bolsos que mostravam a cópia antiga passam a mostrar a que fica.
            await tx
              .update(binderSlots)
              .set({ collectionItemId: twin.id })
              .where(eq(binderSlots.collectionItemId, item.id))
            await tx.delete(collectionItems).where(eq(collectionItems.id, item.id))
            const [merged] = await tx
              .update(collectionItems)
              .set({
                quantity: Math.min(twin.quantity + quantity, MAX_QUANTITY),
                updatedAt: sql`CURRENT_TIMESTAMP`,
              })
              .where(eq(collectionItems.id, twin.id))
              .returning()
            return merged!
          }

          const [updated] = await tx
            .update(collectionItems)
            .set({ variant, condition, quantity, updatedAt: sql`CURRENT_TIMESTAMP` })
            .where(eq(collectionItems.id, item.id))
            .returning()
          return updated!
        })
        .then((row) => (row ? withBinderCount(row) : null))
    },

    /** Retorna true se algo foi removido. */
    async remove(userId: string, id: number) {
      const rows = await db
        .delete(collectionItems)
        .where(byId(userId, id))
        .returning({ id: collectionItems.id })
      return rows.length > 0
    },
  }
}

export type CollectionService = ReturnType<typeof createCollectionService>
