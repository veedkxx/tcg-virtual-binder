import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { DEFAULT_LANGUAGE, ENABLED_LANGUAGES, type Language } from '../../shared/languages'
import { MAX_QUANTITY } from '../../shared/schemas'
import { parseLastBinder, type LastBinder } from '@/lib/lastBinder'

/**
 * Somente estado de UI. Dados do servidor (cartas, coleção) ficam no TanStack Query.
 *
 * O idioma vale para a busca e para cópias e binders novos, e entra nas query keys do catálogo.
 * Coleção e binders misturam idiomas e não dependem dele.
 */
interface UiState {
  language: Language
  searchQuery: string
  searchPage: number
  /** Quantidade escolhida no detalhe antes de confirmar "Adicionar à coleção". */
  pendingQuantity: number
  /** Para o destaque da página inicial. */
  lastBinder: LastBinder | null

  setLanguage: (language: Language) => void
  setSearchQuery: (q: string) => void
  setSearchPage: (page: number) => void
  setPendingQuantity: (n: number) => void
  setLastBinder: (last: LastBinder) => void
}

// localStorage pode não existir ou lançar (aba privada, cookies bloqueados): aí só não lembra.
const safeStorage = createJSONStorage(() => {
  try {
    const probe = '__tcg_binder__'
    window.localStorage.setItem(probe, probe)
    window.localStorage.removeItem(probe)
    return window.localStorage
  } catch {
    return {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    }
  }
})

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      language: DEFAULT_LANGUAGE,
      searchQuery: '',
      searchPage: 1,
      pendingQuantity: 1,
      lastBinder: null,

      setLanguage: (language) => set({ language, searchPage: 1 }),
      setSearchQuery: (searchQuery) => set({ searchQuery, searchPage: 1 }),
      setSearchPage: (searchPage) => set({ searchPage }),
      setPendingQuantity: (n) => set({ pendingQuantity: Math.min(Math.max(n, 1), MAX_QUANTITY) }),
      setLastBinder: (lastBinder) => set({ lastBinder }),
    }),
    {
      name: 'tcg-binder-ui',
      storage: safeStorage,
      // Só o idioma e o último binder sobrevivem a recarregar a página.
      partialize: (s) => ({ language: s.language, lastBinder: s.lastBinder }),
      merge: (persisted, current) => {
        const saved = persisted as { language?: string; lastBinder?: unknown } | undefined
        const known = (ENABLED_LANGUAGES as readonly string[]).includes(saved?.language ?? '')
        return {
          ...current,
          language: known ? (saved!.language as Language) : current.language,
          lastBinder: parseLastBinder(saved?.lastBinder),
        }
      },
    },
  ),
)
