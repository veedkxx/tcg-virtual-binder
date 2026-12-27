import { ChartNoAxesColumn, Heart, Library } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useWishlist } from '@/hooks/useWishlist'
import { cn } from '@/lib/utils'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'inline-flex shrink-0 items-center gap-2 border-b-2 px-2 py-2 sm:px-3 text-sm font-medium transition-colors',
    isActive
      ? 'border-primary text-foreground'
      : 'border-transparent text-muted-foreground hover:text-foreground',
  )

/** Coleção, estatísticas e lista de desejos (o cabeçalho não tem espaço para mais links). */
export function CollectionTabs() {
  const wishlist = useWishlist()
  const wishes = wishlist.data?.items.length ?? 0
  return (
    <nav
      className="flex gap-1 overflow-x-auto border-b [scrollbar-width:none]"
      aria-label="Coleção"
    >
      <NavLink to="/collection" end className={tabClass}>
        <Library className="hidden size-4 sm:block" /> Minha coleção
      </NavLink>
      <NavLink to="/collection/stats" className={tabClass}>
        <ChartNoAxesColumn className="hidden size-4 sm:block" /> Estatísticas
      </NavLink>
      <NavLink to="/wishlist" className={tabClass}>
        <Heart className="hidden size-4 sm:block" /> Lista de desejos
        {wishes > 0 && <span className="tabular-nums text-muted-foreground">({wishes})</span>}
      </NavLink>
    </nav>
  )
}
