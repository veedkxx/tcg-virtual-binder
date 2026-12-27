import { useState } from 'react'
import { BookOpen, Plus } from 'lucide-react'
import { BinderCover } from '@/components/binder/BinderCover'
import { CreateBinderDialog } from '@/components/CreateBinderDialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useBinders } from '@/hooks/useBinders'

export function BindersPage() {
  const binders = useBinders()
  const [creating, setCreating] = useState(false)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Meus binders</h1>
          <p className="text-sm text-muted-foreground">
            Organize a sua coleção em páginas, do jeito que quiser.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus /> Novo binder
        </Button>
      </div>

      {binders.isPending ? (
        <Grid>
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </Grid>
      ) : binders.isError ? (
        <div className="space-y-3 py-16 text-center">
          <p className="text-sm text-destructive">{binders.error.message}</p>
          <Button variant="outline" onClick={() => binders.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : binders.data.items.length === 0 ? (
        <div className="space-y-4 rounded-xl border border-dashed py-16 text-center">
          <BookOpen className="mx-auto size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Você ainda não tem nenhum binder.</p>
          <Button onClick={() => setCreating(true)}>
            <Plus /> Criar o primeiro
          </Button>
        </div>
      ) : (
        <Grid>
          {binders.data.items.map((b) => (
            <BinderCover key={b.id} binder={b} />
          ))}
        </Grid>
      )}

      <CreateBinderDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
}
