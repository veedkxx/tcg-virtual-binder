import { collectionToCsv } from '../../shared/collectionCsv'
import type { CollectionItem } from '../../shared/schemas'

/** Baixa a coleção inteira (sem os filtros da tela) como CSV. */
export function downloadCollection(items: CollectionItem[]) {
  const url = URL.createObjectURL(
    new Blob([collectionToCsv(items)], { type: 'text/csv;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = `colecao-${new Date().toLocaleDateString('sv')}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

/** Texto do arquivo; o Excel em português costuma salvar CSV em Windows-1252, e não em UTF-8. */
export async function readCsvFile(file: File) {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
