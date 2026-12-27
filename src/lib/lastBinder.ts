import { z } from 'zod'

/** Último binder aberto neste navegador; o usuário vai junto para não misturar contas. */
const LastBinderSchema = z.object({ userId: z.string(), binderId: z.string() })
export type LastBinder = z.infer<typeof LastBinderSchema>

/** Valor vindo do localStorage: qualquer coisa fora do formato conta como "nenhum". */
export const parseLastBinder = (value: unknown): LastBinder | null =>
  LastBinderSchema.safeParse(value).data ?? null

/**
 * Separa o binder em destaque dos outros. Sem registro deste usuário (outro aparelho, binder
 * apagado), o destaque é o primeiro da lista, que vem do servidor pelo mais recente alterado.
 */
export function splitLastBinder<T extends { id: string }>(
  binders: T[],
  last: LastBinder | null,
  userId: string,
) {
  const opened = last?.userId === userId ? binders.find((b) => b.id === last.binderId) : undefined
  const featured = opened ?? binders[0] ?? null
  return {
    featured,
    opened: Boolean(opened),
    others: binders.filter((b) => b !== featured),
  }
}
