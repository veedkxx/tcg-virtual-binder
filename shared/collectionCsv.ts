import {
  CONDITIONS,
  CONDITION_LABELS,
  VARIANTS,
  VARIANT_PATTERN,
  variantLabel,
  type Condition,
  type Variant,
} from './copies.js'
import { ENABLED_LANGUAGES, LANGUAGE_LABELS, type Language } from './languages.js'
import { MAX_QUANTITY, type CollectionItem } from './schemas.js'
import { normalizeText } from './text.js'

/**
 * CSV da coleção. Só as cinco primeiras colunas são lidas na importação (e só `id_carta` é
 * obrigatória); as outras são para quem abre a planilha. Separado por ";" e com BOM, que é o que o
 * Excel em português espera; a importação também aceita "," e tab.
 */
const COLUMNS: [string, (i: CollectionItem) => string | number | null][] = [
  ['id_carta', (i) => i.cardId],
  ['idioma', (i) => i.language],
  ['variante', (i) => i.variant],
  ['condicao', (i) => i.condition],
  ['quantidade', (i) => i.quantity],
  ['nome', (i) => i.name],
  ['colecao', (i) => i.setName],
  ['numero', (i) => i.localId],
  ['raridade', (i) => i.rarity],
  ['tipos', (i) => i.types?.join(', ') ?? null],
  ['artista', (i) => i.illustrator],
]

function cell(value: string | number | null) {
  let text = String(value ?? '')
  // Texto que começa assim viraria fórmula ao abrir a planilha.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function collectionToCsv(items: CollectionItem[]) {
  const lines = [
    COLUMNS.map(([name]) => name),
    ...items.map((i) => COLUMNS.map(([, get]) => cell(get(i)))),
  ]
  return '\uFEFF' + lines.map((l) => l.join(';')).join('\r\n') + '\r\n'
}

export interface CsvCopy {
  /** Linha do arquivo (1 = cabeçalho); a primeira, se a mesma cópia se repetir. */
  line: number
  cardId: string
  language: Language
  /** Vazia no arquivo: vale a primeira em que a carta foi impressa. */
  variant?: Variant
  condition: Condition
  quantity: number
}

export interface CsvProblem {
  line: number
  message: string
}

/** Linhas e células, respeitando aspas (que podem conter separador, aspas dobradas e quebras). */
function parseCells(text: string, separator: string) {
  const rows: { line: number; cells: string[] }[] = []
  let line = 1
  let row = { line, cells: [] as string[] }
  let value = ''
  let quoted = false
  const endRow = () => {
    row.cells.push(value)
    value = ''
    if (row.cells.some((c) => c.trim())) rows.push(row)
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '\n') line++
    if (quoted) {
      if (c !== '"') value += c
      else if (text[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = false
    } else if (c === '"' && value === '') quoted = true
    else if (c === separator) {
      row.cells.push(value)
      value = ''
    } else if (c === '\n') {
      endRow()
      row = { line, cells: [] }
    } else value += c
  }
  endRow()
  return rows
}

const HEADERS = {
  cardId: ['id_carta', 'card_id', 'id'],
  language: ['idioma', 'language'],
  variant: ['variante', 'variant'],
  condition: ['condicao', 'condition'],
  quantity: ['quantidade', 'quantity', 'qtd'],
}

/** Aceita o código ("reverse", "NM", "pt") ou o nome em português ("Reverse holo", "Inglês"). */
function lookup<T extends string>(codes: readonly T[], label: (code: T) => string) {
  const map = new Map(
    codes.flatMap((c) => [
      [normalizeText(c), c],
      [normalizeText(label(c)), c],
    ]),
  )
  return (value: string) => map.get(normalizeText(value))
}
const findLanguage = lookup(ENABLED_LANGUAGES, (l) => LANGUAGE_LABELS[l])
const findCondition = lookup(CONDITIONS, (c) => CONDITION_LABELS[c])
const findBaseVariant = lookup(VARIANTS, variantLabel)

/**
 * Lê o CSV: as cópias prontas para importar e as linhas com problema. Linhas da mesma cópia viram
 * uma só, somando as quantidades. `defaultLanguage` vale para linhas sem idioma.
 */
export function parseCollectionCsv(
  text: string,
  defaultLanguage: Language,
): { copies: CsvCopy[]; problems: CsvProblem[] } {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const firstLine = clean.slice(0, (clean + '\n').indexOf('\n'))
  const separator = [';', ',', '\t'].reduce((best, s) =>
    firstLine.split(s).length > firstLine.split(best).length ? s : best,
  )
  const [header, ...rows] = parseCells(clean, separator)
  const names = (header?.cells ?? []).map((h) => normalizeText(h).replace(/\s+/g, '_'))
  const column = (key: keyof typeof HEADERS) => names.findIndex((n) => HEADERS[key].includes(n))
  const at = {
    cardId: column('cardId'),
    language: column('language'),
    variant: column('variant'),
    condition: column('condition'),
    quantity: column('quantity'),
  }
  if (at.cardId < 0) {
    return { copies: [], problems: [{ line: 1, message: 'Falta a coluna id_carta.' }] }
  }

  const copies = new Map<string, CsvCopy>()
  const problems: CsvProblem[] = []
  for (const { line, cells } of rows) {
    const read = (key: keyof typeof HEADERS) => (cells[at[key]] ?? '').trim()
    const bad = (message: string) => problems.push({ line, message })

    const cardId = read('cardId')
    const language = read('language') ? findLanguage(read('language')) : defaultLanguage
    const rawVariant = read('variant')
    const variant = VARIANT_PATTERN.test(rawVariant) ? rawVariant : findBaseVariant(rawVariant)
    const condition = read('condition') ? findCondition(read('condition')) : 'NM'
    const quantity = read('quantity') ? Number(read('quantity')) : 1

    if (!cardId || cardId.length > 100) bad('Sem o id da carta.')
    else if (!language) bad(`Idioma desconhecido: "${read('language')}".`)
    else if (rawVariant && !variant) bad(`Variante desconhecida: "${rawVariant}".`)
    else if (!condition) bad(`Condição desconhecida: "${read('condition')}".`)
    else if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      bad(`Quantidade inválida: "${read('quantity')}".`)
    } else {
      const key = [cardId, language, variant, condition].join('|')
      const same = copies.get(key)
      if (same) same.quantity = Math.min(same.quantity + quantity, MAX_QUANTITY)
      else copies.set(key, { line, cardId, language, variant, condition, quantity })
    }
  }
  return { copies: [...copies.values()], problems }
}
