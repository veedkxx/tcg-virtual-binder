import { z } from 'zod'
import { CONDITIONS, DEFAULT_CONDITION, VARIANT_PATTERN } from './copies.js'
import { DEFAULT_LANGUAGE, ENABLED_LANGUAGES } from './languages.js'
import { BINDER_COLORS, ORGANIZE_BY } from './binderStyle.js'
import { SET_TYPES } from './setTypes.js'

export const MAX_QUANTITY = 9999
export const SEARCH_PAGE_SIZE = 20
/** Bolsos por página do binder (3x3). */
export const POCKETS_PER_PAGE = 9
/** Teto técnico de posições (10 mil páginas); na prática o binder não tem limite. */
export const MAX_BINDER_POSITION = 10_000 * POCKETS_PER_PAGE - 1

export const LanguageSchema = z.enum(ENABLED_LANGUAGES)
/** Código da variante (ver `shared/copies.ts`): `normal`, `reverse:pokeball`… */
export const VariantSchema = z.string().max(100).regex(VARIANT_PATTERN)
export const ConditionSchema = z.enum(CONDITIONS)
export const SetTypeSchema = z.enum(SET_TYPES)

// ---------- Cartas (TCGdex normalizado) ----------

export const CardSummarySchema = z.object({
  id: z.string(),
  localId: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
})
export type CardSummary = z.infer<typeof CardSummarySchema>

export const CardSearchResponseSchema = z.object({
  items: z.array(CardSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  // A API do TCGdex não retorna total; "hasMore" é inferido pelo tamanho da página.
  hasMore: z.boolean(),
})
export type CardSearchResponse = z.infer<typeof CardSearchResponseSchema>

export const CardDetailSchema = CardSummarySchema.extend({
  language: LanguageSchema,
  imageHighUrl: z.string().nullable(),
  category: z.string().nullable(),
  rarity: z.string().nullable(),
  illustrator: z.string().nullable(),
  hp: z.number().nullable(),
  types: z.array(z.string()),
  description: z.string().nullable(),
  /** Todas as impressões da carta, inclusive especiais (Grand Master Set). Nunca vazio. */
  variants: z.array(VariantSchema).min(1),
  /** Só as impressões comuns de booster (sem carimbo nem acabamento especial): Master Set. */
  boosterVariants: z.array(VariantSchema).min(1),
  set: z.object({
    id: z.string(),
    name: z.string(),
    logoUrl: z.string().nullable(),
    cardCount: z.number().nullable(),
  }),
})
export type CardDetail = z.infer<typeof CardDetailSchema>

// ---------- Coleções do TCGdex (sets) ----------

export const SetSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  logoUrl: z.string().nullable(),
  symbolUrl: z.string().nullable(),
  /** Total de cartas, incluindo as secretas. */
  cardCount: z.number().nullable(),
  /** Último número oficial (sem as secretas): Core Set. */
  officialCount: z.number().nullable(),
})
export type SetSummary = z.infer<typeof SetSummarySchema>

export const SetListResponseSchema = z.object({ items: z.array(SetSummarySchema) })

export const SetDetailSchema = SetSummarySchema.extend({
  cards: z.array(CardSummarySchema),
})
export type SetDetail = z.infer<typeof SetDetailSchema>

// ---------- Busca pelo número impresso (scanner) ----------

export const NumberedCardSchema = CardSummarySchema.extend({
  set: z.object({ id: z.string(), name: z.string(), symbolUrl: z.string().nullable() }),
})
export type NumberedCard = z.infer<typeof NumberedCardSchema>
export const NumberedCardsResponseSchema = z.object({ items: z.array(NumberedCardSchema) })

// ---------- Coleção ----------

export const CollectionItemSchema = z.object({
  id: z.number().int(),
  cardId: z.string(),
  language: LanguageSchema,
  variant: VariantSchema,
  condition: ConditionSchema,
  quantity: z.number().int().min(1),
  /** Pokémon, Treinador, Energia… e tipos (Fogo, Água…); null em cópias ainda não completadas. */
  category: z.string().nullable(),
  types: z.array(z.string()).nullable(),
  illustrator: z.string().nullable(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  setId: z.string().nullable(),
  setName: z.string().nullable(),
  localId: z.string().nullable(),
  rarity: z.string().nullable(),
  /** Em quantos binders diferentes esta cópia aparece. */
  binderCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Só ao adicionar: quantos desejos a cópia nova riscou da lista de desejos. */
  wishlistRemoved: z.number().int().optional(),
})
export type CollectionItem = z.infer<typeof CollectionItemSchema>

export const CollectionResponseSchema = z.object({
  items: z.array(CollectionItemSchema),
  totals: z.object({
    uniqueCards: z.number().int(),
    totalCards: z.number().int(),
  }),
})
export type CollectionResponse = z.infer<typeof CollectionResponseSchema>

// ---------- Binders a partir de uma busca (Pokémon ou artista) ----------

export const SEARCH_FIELDS = ['name', 'illustrator'] as const
export const SearchFieldSchema = z.enum(SEARCH_FIELDS)
export type SearchField = z.infer<typeof SearchFieldSchema>

/** Ordem das cartas num binder de busca: lançamento (antigas/novas primeiro) ou nome. */
export const SEARCH_SORTS = ['oldest', 'newest', 'name'] as const
export const SearchSortSchema = z.enum(SEARCH_SORTS)
export type SearchSort = z.infer<typeof SearchSortSchema>

export const BinderSearchSchema = z.object({
  field: SearchFieldSchema,
  query: z.string().trim().min(2).max(60),
  sort: SearchSortSchema,
})
export type BinderSearch = z.infer<typeof BinderSearchSchema>

export const SearchCandidatesQuerySchema = BinderSearchSchema.extend({
  lang: LanguageSchema.default(DEFAULT_LANGUAGE),
})

/** Carta encontrada pela busca; `exact` = o nome é exatamente o buscado (ex.: só "Pikachu"). */
export const SearchCandidateSchema = CardSummarySchema.extend({ exact: z.boolean() })
export type SearchCandidate = z.infer<typeof SearchCandidateSchema>
export const SearchCandidatesResponseSchema = z.object({ items: z.array(SearchCandidateSchema) })

export const NewBinderCardsResponseSchema = z.object({
  items: z.array(SearchCandidateSchema),
  removed: z.array(SearchCandidateSchema),
})

export const IllustratorsResponseSchema = z.object({ items: z.array(z.string()) })

export const AddCardsToBinderSchema = z.object({
  cardIds: z.array(z.string().min(1).max(100)).min(1).max(2000),
})

// ---------- Binders ----------

/**
 * Carta reservada para um bolso de binder criado a partir de uma coleção. No Master Set o bolso
 * também é de uma variante (normal/reverse/holo); sem `variant`, qualquer cópia serve.
 */
export const BinderTemplateCardSchema = CardSummarySchema.extend({
  variant: VariantSchema.optional(),
})
export type BinderTemplateCard = z.infer<typeof BinderTemplateCardSchema>

export const BinderSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  language: LanguageSchema,
  /** Coleção de origem; null = binder em branco. */
  set: z.object({ id: z.string(), name: z.string(), logoUrl: z.string().nullable() }).nullable(),
  /** Core ou Master; null em binder em branco e nos criados antes da Sprint 4. */
  setType: SetTypeSchema.nullable(),
  /** Busca de origem (binder por Pokémon ou artista); null nos outros. */
  search: BinderSearchSchema.nullable(),
  /** Aparência: cor e imagem de capa (uma carta do binder); null = padrão. */
  color: z.enum(BINDER_COLORS).nullable(),
  coverImageUrl: z.string().nullable(),
  /** Bolsos ocupados. */
  filled: z.number().int(),
  /** Bolsos reservados pela coleção de origem (null em binder em branco). */
  templateSize: z.number().int().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type BinderSummary = z.infer<typeof BinderSummarySchema>

export const BinderListResponseSchema = z.object({ items: z.array(BinderSummarySchema) })

export const BinderSlotSchema = z.object({
  position: z.number().int(),
  item: CollectionItemSchema,
})

export const BinderDetailSchema = BinderSummarySchema.extend({
  slots: z.array(BinderSlotSchema),
  template: z.array(BinderTemplateCardSchema).nullable(),
})
export type BinderDetail = z.infer<typeof BinderDetailSchema>

export const FillBinderResponseSchema = z.object({ placed: z.number().int() })

export const CompleteCollectionResponseSchema = z.object({
  updated: z.number().int(),
  more: z.boolean(),
})

// ---------- Usuário ----------

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
})
export type User = z.infer<typeof UserSchema>

// `user: null` = ninguém logado (resposta 200, não erro).
export const MeResponseSchema = z.object({ user: UserSchema.nullable() })

// ---------- Inputs (validados no servidor, reutilizáveis no cliente) ----------

const QuantitySchema = z.number().int().min(1).max(MAX_QUANTITY)

export const LangQuerySchema = z.object({
  lang: LanguageSchema.default(DEFAULT_LANGUAGE),
})

/** Coleção e binders: sem `lang`, todos os idiomas (binders e coleção podem misturar idiomas). */
export const OptionalLangQuerySchema = z.object({
  lang: LanguageSchema.optional(),
})

export const SearchQuerySchema = LangQuerySchema.extend({
  q: z.string().trim().min(2).max(60),
  page: z.coerce.number().int().min(1).max(500).default(1),
})

/** Número impresso na carta: com o total ("025/198") ou, nas promos, com a coleção. */
export const CardNumberQuerySchema = LangQuerySchema.extend({
  number: z.string().regex(/^[A-Z]{0,4}\d{1,3}$/i),
  total: z.coerce.number().int().min(1).max(999).optional(),
  setId: z.string().trim().min(1).max(40).optional(),
}).refine((q) => q.total !== undefined || q.setId !== undefined, {
  message: 'Informe total ou setId.',
})

export const AddToCollectionSchema = z.object({
  cardId: z.string().trim().min(1).max(100),
  language: LanguageSchema.default(DEFAULT_LANGUAGE),
  /** Sem variante, vale a primeira em que a carta foi impressa. */
  variant: VariantSchema.optional(),
  condition: ConditionSchema.default(DEFAULT_CONDITION),
  quantity: QuantitySchema.default(1),
})
export type AddToCollectionInput = z.input<typeof AddToCollectionSchema>

/** Cópias por requisição na importação (cada carta nova é conferida no TCGdex). */
export const IMPORT_BATCH_SIZE = 25

/** `set`: a cópia fica com a quantidade do arquivo; `add`: soma à que já existe. */
export const IMPORT_MODES = ['set', 'add'] as const
export type ImportMode = (typeof IMPORT_MODES)[number]

export const ImportCollectionSchema = z.object({
  mode: z.enum(IMPORT_MODES),
  items: z.array(AddToCollectionSchema).min(1).max(IMPORT_BATCH_SIZE),
})
export type ImportCollectionInput = z.input<typeof ImportCollectionSchema>

export const ImportCollectionResponseSchema = z.object({
  /** Quantos itens do pedido entraram. */
  imported: z.number().int(),
  /** Os que não entraram, pela posição no pedido. */
  failed: z.array(z.object({ index: z.number().int(), message: z.string() })),
  wishlistRemoved: z.number().int(),
})

export const CollectionItemIdSchema = z.coerce.number().int().positive()

/** Muda quantidade, variante e/ou condição de uma cópia. */
export const UpdateCollectionItemSchema = z
  .object({
    quantity: QuantitySchema.optional(),
    variant: VariantSchema.optional(),
    condition: ConditionSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Informe quantity, variant ou condition.',
  })
export type UpdateCollectionItemInput = z.infer<typeof UpdateCollectionItemSchema>

const BinderNameSchema = z.string().trim().min(1).max(60)

export const CreateBinderSchema = z
  .object({
    name: BinderNameSchema,
    language: LanguageSchema.default(DEFAULT_LANGUAGE),
    /** Coleção do TCGdex para usar como molde (opcional). */
    setId: z.string().trim().min(1).max(40).optional(),
    /** Com molde: Core Set (uma de cada carta numerada) ou Master Set (cada versão). */
    setType: SetTypeSchema.default('core'),
    /** Binder a partir de uma busca: as cartas marcadas (as outras ficam como removidas). */
    search: BinderSearchSchema.extend({
      cardIds: z.array(z.string().min(1).max(100)).min(1).max(2000),
    }).optional(),
    /** Com molde: já coloca nos bolsos as cartas que o usuário tem. */
    fill: z.boolean().default(false),
  })
  .refine((b) => !(b.setId && b.search), { message: 'Use setId ou search, não os dois.' })
export type CreateBinderInput = z.input<typeof CreateBinderSchema>

/** Nome, cor e capa; `null` volta ao padrão. Pelo menos um campo. */
export const UpdateBinderSchema = z
  .object({
    name: BinderNameSchema.optional(),
    color: z.enum(BINDER_COLORS).nullable().optional(),
    coverImageUrl: z
      .string()
      .max(300)
      .regex(/^https:\/\/assets\.tcgdex\.net\//)
      .nullable()
      .optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Informe name, color ou coverImageUrl.',
  })
export type UpdateBinderInput = z.input<typeof UpdateBinderSchema>

export const BinderPositionSchema = z.coerce.number().int().min(0).max(MAX_BINDER_POSITION)

/** Adiciona a carta reservada do bolso à coleção e já coloca no bolso. */
export const AddToPocketSchema = z.object({
  /** Sem idioma, vale o do binder. */
  language: LanguageSchema.optional(),
  variant: VariantSchema.optional(),
  condition: ConditionSchema.default(DEFAULT_CONDITION),
  quantity: QuantitySchema.default(1),
})
export type AddToPocketInput = z.input<typeof AddToPocketSchema>

export const PutSlotSchema = z.object({
  collectionItemId: z.number().int().positive(),
})

// ---------- Binder livre: mover, páginas e organizar ----------

export const MoveSlotSchema = z.object({
  from: BinderPositionSchema,
  to: BinderPositionSchema,
})

export const PageActionSchema = z.object({
  page: z
    .number()
    .int()
    .min(0)
    .max(MAX_BINDER_POSITION / POCKETS_PER_PAGE),
  action: z.enum(['insert', 'remove']),
})

export const OrganizeBinderSchema = z.object({ by: z.enum(ORGANIZE_BY) })

// ---------- Lista de desejos ----------

/** `language`/`variant` null = qualquer idioma/versão serve. */
export const WishlistItemSchema = z.object({
  id: z.number().int(),
  cardId: z.string(),
  language: LanguageSchema.nullable(),
  variant: VariantSchema.nullable(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  setName: z.string().nullable(),
  localId: z.string().nullable(),
  createdAt: z.string(),
})
export type WishlistItem = z.infer<typeof WishlistItemSchema>

export const WishlistResponseSchema = z.object({ items: z.array(WishlistItemSchema) })

export const AddToWishlistSchema = z.object({
  cardId: z.string().trim().min(1).max(100),
  /** Idioma usado para buscar nome e imagem da carta. */
  lang: LanguageSchema.default(DEFAULT_LANGUAGE),
  /** Desejo específico (opcional): só este idioma e/ou esta versão. */
  language: LanguageSchema.nullable().default(null),
  variant: VariantSchema.nullable().default(null),
})
export type AddToWishlistInput = z.input<typeof AddToWishlistSchema>
