import { useState } from 'react'
import { Upload } from 'lucide-react'
import { parseCollectionCsv, type CsvCopy, type CsvProblem } from '../../shared/collectionCsv'
import type { ImportMode } from '../../shared/schemas'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useImportCollection } from '@/hooks/useCollection'
import { readCsvFile } from '@/lib/csvFile'
import { useUiStore } from '@/store/ui'

const MODES: { value: ImportMode; label: string; description: string }[] = [
  {
    value: 'set',
    label: 'Usar a quantidade do arquivo',
    description: 'Cópia que você já tem fica com a quantidade do arquivo. Bom para restaurar.',
  },
  {
    value: 'add',
    label: 'Somar às que já tenho',
    description: 'Importar o mesmo arquivo duas vezes conta duas vezes.',
  },
]

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Importa um CSV: mostra o que foi lido, importa em lotes e lista o que não entrou. */
export function ImportCollectionButton() {
  const language = useUiStore((s) => s.language)
  const run = useImportCollection()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<ImportMode>('set')
  const [file, setFile] = useState<{ copies: CsvCopy[]; problems: CsvProblem[] } | null>(null)

  const start = (copies: CsvCopy[]) => run.mutate({ copies, mode })
  const choose = async (chosen: File | undefined) => {
    run.reset()
    if (!chosen) return setFile(null)
    try {
      setFile(parseCollectionCsv(await readCsvFile(chosen), language))
    } catch {
      setFile({ copies: [], problems: [{ line: 1, message: 'Não foi possível ler o arquivo.' }] })
    }
  }

  const copies = file?.copies ?? []
  const cards = copies.reduce((sum, c) => sum + c.quantity, 0)
  const result = run.data
  const total = run.variables?.copies.length ?? 0

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setFile(null)
          run.reset()
          setOpen(true)
        }}
      >
        <Upload /> Importar CSV
      </Button>
      {/* Durante a importação o diálogo não fecha: ele é quem mostra o que falhou. */}
      <Dialog open={open} onOpenChange={(o) => !run.isPending && setOpen(o)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Importar CSV</DialogTitle>
            <DialogDescription>
              Use um arquivo no formato do “Exportar CSV”. Só a coluna id_carta é obrigatória;
              idioma, variante, condicao e quantidade são opcionais. Nada sai da sua coleção.
            </DialogDescription>
          </DialogHeader>

          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            aria-label="Arquivo CSV"
            disabled={run.isPending}
            onChange={(e) => void choose(e.target.files?.[0])}
            className="w-full min-w-0 text-sm file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-input file:bg-background file:px-3 file:text-sm file:font-medium file:text-foreground"
          />

          {file && !run.isPending && !result && (
            <>
              <p className="text-sm">
                {copies.length > 0
                  ? `${count(copies.length, 'cópia pronta', 'cópias prontas')} para importar (${count(cards, 'carta', 'cartas')}).`
                  : 'Nenhuma cópia para importar neste arquivo.'}
              </p>
              <Problems title="Linhas ignoradas" problems={file.problems} />
              {copies.length > 0 && (
                <div className="grid gap-2" role="radiogroup" aria-label="Cópias que já tenho">
                  {MODES.map((m) => (
                    <label key={m.value} className="flex cursor-pointer gap-2 text-sm">
                      <input
                        type="radio"
                        name="import-mode"
                        checked={mode === m.value}
                        onChange={() => setMode(m.value)}
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                      />
                      <span>
                        {m.label}
                        <span className="block text-xs text-muted-foreground">{m.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}

          {run.isPending && (
            <div className="grid gap-1.5">
              <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
                Importando {run.done} de {total}…
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${total ? (run.done / total) * 100 : 0}%` }}
                />
              </div>
            </div>
          )}

          {result && (
            <>
              <p className="text-sm" role="status">
                {count(result.imported, 'cópia importada', 'cópias importadas')}.
                {result.wishlistRemoved > 0 &&
                  ` ${count(result.wishlistRemoved, 'desejo riscado', 'desejos riscados')} da lista.`}
              </p>
              <Problems title="Não entraram" problems={result.failed.map((f) => f.problem)} />
            </>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={run.isPending} onClick={() => setOpen(false)}>
              {result ? 'Fechar' : 'Cancelar'}
            </Button>
            {result ? (
              result.failed.length > 0 && (
                <Button onClick={() => start(result.failed.map((f) => f.copy))}>
                  Tentar de novo ({result.failed.length})
                </Button>
              )
            ) : (
              <Button disabled={copies.length === 0 || run.isPending} onClick={() => start(copies)}>
                Importar
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Problems({ title, problems }: { title: string; problems: CsvProblem[] }) {
  if (problems.length === 0) return null
  return (
    <div className="grid gap-1 text-sm">
      <p className="font-medium">
        {title} ({problems.length})
      </p>
      <ul className="max-h-40 overflow-y-auto rounded-lg border p-2 text-xs text-muted-foreground">
        {problems.map((p) => (
          <li key={p.line}>
            Linha {p.line}: {p.message}
          </li>
        ))}
      </ul>
    </div>
  )
}
