import { Check } from 'lucide-react'
import type { SearchCandidate } from '../../../shared/schemas'
import { CardImage } from '@/components/CardImage'
import { cn } from '@/lib/utils'

/** Cartas que marcam/desmarcam com um toque. */
export function SelectableCardGrid(props: {
  items: SearchCandidate[]
  selected: Set<string>
  onChange: (selected: Set<string>) => void
  className?: string
}) {
  const toggle = (id: string) => {
    const next = new Set(props.selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    props.onChange(next)
  }

  return (
    <div className={cn('grid grid-cols-4 gap-2 sm:grid-cols-6', props.className)}>
      {props.items.map((c) => {
        const on = props.selected.has(c.id)
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => toggle(c.id)}
            aria-pressed={on}
            title={`${c.name} · ${c.id}`}
            className="relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CardImage
              src={c.imageUrl}
              alt={c.name}
              className={cn('transition-opacity', !on && 'opacity-30 grayscale')}
            />
            <span
              className={cn(
                'absolute right-1 top-1 flex size-5 items-center justify-center rounded border bg-background/90 shadow',
                on && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              {on && <Check className="size-3.5" />}
            </span>
            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
              {c.name}
            </span>
          </button>
        )
      })}
    </div>
  )
}
