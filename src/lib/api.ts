import { z } from 'zod'
import type { OrganizeBy } from '../../shared/binderStyle'
import type { CardNumber } from '../../shared/cardNumber'
import type { Language } from '../../shared/languages'
import {
  BinderDetailSchema,
  BinderListResponseSchema,
  BinderSummarySchema,
  CardDetailSchema,
  CardSearchResponseSchema,
  CollectionItemSchema,
  CollectionResponseSchema,
  CompleteCollectionResponseSchema,
  FillBinderResponseSchema,
  ImportCollectionResponseSchema,
  IllustratorsResponseSchema,
  NewBinderCardsResponseSchema,
  NumberedCardsResponseSchema,
  SearchCandidatesResponseSchema,
  MeResponseSchema,
  SetListResponseSchema,
  type AddToCollectionInput,
  type AddToPocketInput,
  type AddToWishlistInput,
  type UpdateBinderInput,
  WishlistItemSchema,
  WishlistResponseSchema,
  type BinderSearch,
  type ImportCollectionInput,
  type UpdateCollectionItemInput,
  type CreateBinderInput,
} from '../../shared/schemas'

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<S extends z.ZodTypeAny>(
  path: string,
  schema: S,
  init?: { method: string; body?: unknown },
): Promise<z.infer<S>> {
  const res = await fetch(path, {
    method: init?.method,
    headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  })

  if (res.status === 204) return undefined as z.infer<S>

  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string } } | null)?.error
    throw new ApiError(res.status, err?.code ?? 'UNKNOWN', err?.message ?? 'Erro inesperado.')
  }
  return schema.parse(json)
}

const qs = (params: Record<string, string | number>) =>
  new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()

export const api = {
  // O login em si é uma navegação (GET /api/auth/google), não uma chamada fetch.
  getMe: () => request('/api/auth/me', MeResponseSchema),

  logout: () => request('/api/auth/logout', z.undefined(), { method: 'POST' }),

  searchCards: (q: string, page: number, lang: Language) =>
    request(`/api/cards?${qs({ q, page, lang })}`, CardSearchResponseSchema),

  getCard: (id: string, lang: Language) =>
    request(`/api/cards/${encodeURIComponent(id)}?${qs({ lang })}`, CardDetailSchema),

  /** Cartas com o número impresso (mais de uma se houver coleções com o mesmo total). */
  findCardsByNumber: ({ number, total, setId }: CardNumber, lang: Language) =>
    request(
      `/api/cards/by-number?${qs({ number, lang, ...(total ? { total } : {}), ...(setId ? { setId } : {}) })}`,
      NumberedCardsResponseSchema,
    ),

  /** Todas as cópias, em todos os idiomas (o filtro por idioma é na tela). */
  getCollection: () => request('/api/collection', CollectionResponseSchema),

  completeCollection: () =>
    request('/api/collection/complete', CompleteCollectionResponseSchema, { method: 'POST' }),

  addToCollection: (input: AddToCollectionInput) =>
    request('/api/collection', CollectionItemSchema, { method: 'POST', body: input }),

  importCollection: (input: ImportCollectionInput) =>
    request('/api/collection/import', ImportCollectionResponseSchema, {
      method: 'POST',
      body: input,
    }),

  updateCollectionItem: (id: number, patch: UpdateCollectionItemInput) =>
    request(`/api/collection/${id}`, CollectionItemSchema, { method: 'PATCH', body: patch }),

  removeCollectionItem: (id: number) =>
    request(`/api/collection/${id}`, z.undefined(), { method: 'DELETE' }),

  listSets: (lang: Language) => request(`/api/sets?${qs({ lang })}`, SetListResponseSchema),

  /** Todos os binders, em todos os idiomas. */
  listBinders: () => request('/api/binders', BinderListResponseSchema),

  getBinder: (id: string) => request(`/api/binders/${encodeURIComponent(id)}`, BinderDetailSchema),

  createBinder: (input: CreateBinderInput) =>
    request('/api/binders', BinderSummarySchema, { method: 'POST', body: input }),

  /** Nome, cor e capa (null volta ao padrão). */
  updateBinder: (id: string, patch: UpdateBinderInput) =>
    request(`/api/binders/${encodeURIComponent(id)}`, z.undefined(), {
      method: 'PATCH',
      body: patch,
    }),

  moveSlot: (id: string, from: number, to: number) =>
    request(`/api/binders/${encodeURIComponent(id)}/move`, z.undefined(), {
      method: 'POST',
      body: { from, to },
    }),

  binderPage: (id: string, page: number, action: 'insert' | 'remove') =>
    request(`/api/binders/${encodeURIComponent(id)}/pages`, z.undefined(), {
      method: 'POST',
      body: { page, action },
    }),

  organizeBinder: (id: string, by: OrganizeBy) =>
    request(
      `/api/binders/${encodeURIComponent(id)}/organize`,
      z.object({ organized: z.number() }),
      {
        method: 'POST',
        body: { by },
      },
    ),

  getWishlist: () => request('/api/wishlist', WishlistResponseSchema),

  addToWishlist: (input: AddToWishlistInput) =>
    request('/api/wishlist', WishlistItemSchema, { method: 'POST', body: input }),

  removeFromWishlist: (id: number) =>
    request(`/api/wishlist/${id}`, z.undefined(), { method: 'DELETE' }),

  deleteBinder: (id: string) =>
    request(`/api/binders/${encodeURIComponent(id)}`, z.undefined(), { method: 'DELETE' }),

  fillBinder: (id: string) =>
    request(`/api/binders/${encodeURIComponent(id)}/fill`, FillBinderResponseSchema, {
      method: 'POST',
    }),

  putSlot: (id: string, position: number, collectionItemId: number) =>
    request(`/api/binders/${encodeURIComponent(id)}/slots/${position}`, z.undefined(), {
      method: 'PUT',
      body: { collectionItemId },
    }),

  addToPocket: (id: string, position: number, input: AddToPocketInput = {}) =>
    request(`/api/binders/${encodeURIComponent(id)}/slots/${position}/add`, CollectionItemSchema, {
      method: 'POST',
      body: input,
    }),

  clearSlot: (id: string, position: number) =>
    request(`/api/binders/${encodeURIComponent(id)}/slots/${position}`, z.undefined(), {
      method: 'DELETE',
    }),

  searchCandidates: (search: BinderSearch, lang: Language) =>
    request(`/api/search/candidates?${qs({ ...search, lang })}`, SearchCandidatesResponseSchema),

  listIllustrators: (lang: Language) =>
    request(`/api/search/illustrators?${qs({ lang })}`, IllustratorsResponseSchema),

  newBinderCards: (id: string) =>
    request(`/api/binders/${encodeURIComponent(id)}/new-cards`, NewBinderCardsResponseSchema),

  addBinderCards: (id: string, cardIds: string[]) =>
    request(`/api/binders/${encodeURIComponent(id)}/cards`, z.object({ added: z.number() }), {
      method: 'POST',
      body: { cardIds },
    }),

  removeReserved: (id: string, position: number) =>
    request(
      `/api/binders/${encodeURIComponent(id)}/template/${position}`,
      z.object({ templateSize: z.number() }).passthrough(),
      { method: 'DELETE' },
    ),
}
