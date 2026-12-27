import type { BinderSummary } from '../../shared/schemas'
import { SET_TYPE_LABELS } from '../../shared/setTypes'

/** Origem do binder: "Amigos de Jornada · Master Set", "Artista: Mitsuhiro Arita", "Binder livre". */
export function binderOrigin(b: Pick<BinderSummary, 'set' | 'search' | 'setType'>) {
  const origin = b.set
    ? b.set.name
    : b.search
      ? `${b.search.field === 'name' ? 'Pokémon' : 'Artista'}: ${b.search.query}`
      : 'Binder livre'
  return b.setType ? `${origin} · ${SET_TYPE_LABELS[b.setType]}` : origin
}
