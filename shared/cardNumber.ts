/** Número impresso na carta: "025/198", "TG05/TG30", "SWSH050", "SVP 085". */
export interface CardNumber {
  /** Como no TCGdex, com prefixo e zeros: "025", "TG05", "SWSH050". */
  number: string
  /** Total impresso; null nas promos, que não têm. */
  total: number | null
  /** Coleção, quando o próprio número já diz qual é (promos); null = descobrir pelo total. */
  setId: string | null
}

/** Promos com o prefixo no número (SWSH050): a coleção delas no TCGdex. */
const PREFIX_SETS: Record<string, string> = { SWSH: 'swshp', SM: 'smp', XY: 'xyp', BW: 'bwp' }
/** Promos com a sigla da coleção ao lado do número (SVP PT 085). */
const CODE_SETS: Record<string, string> = { SVP: 'svp', MEP: 'mep' }

const NUMBERED = /(?<![A-Z0-9])([A-Z]{0,2}\d{1,3})\s*\/\s*[A-Z]{0,2}(\d{2,3})(?!\d)/g
const PREFIXED = /(?<![A-Z0-9])(SWSH|SM|XY|BW)\s?(\d{2,3})(?![\d/])/g
const CODED = /(?<![A-Z0-9])(SVP|MEP)\s*(?:PT|EN|ES|FR|DE|IT)?\s*(\d{3})(?![\d/])/g

/** Todos os números de carta de um texto (lido pela câmera ou digitado), sem repetir. */
export function findCardNumbers(text: string): CardNumber[] {
  const upper = text.toUpperCase()
  const found = [
    ...[...upper.matchAll(NUMBERED)].map((m) => ({
      number: m[1]!,
      total: Number(m[2]),
      setId: null,
    })),
    ...[...upper.matchAll(PREFIXED)].map((m) => ({
      number: m[1]! + m[2]!,
      total: null,
      setId: PREFIX_SETS[m[1]!]!,
    })),
    ...[...upper.matchAll(CODED)].map((m) => ({
      number: m[2]!,
      total: null,
      setId: CODE_SETS[m[1]!]!,
    })),
  ].filter((n) => /[1-9]/.test(n.number) && n.total !== 0)
  return [...new Map(found.map((n) => [cardNumberLabel(n), n])).values()]
}

/** "025/198"; nas promos, "SWSH050" ou "SVP 085". */
export function cardNumberLabel({ number, total, setId }: CardNumber): string {
  if (total !== null) return `${number}/${String(total).padStart(number.length, '0')}`
  return /^\d/.test(number) ? `${setId?.toUpperCase()} ${number}` : number
}

const withoutZeros = (s: string) => s.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1')

/** Cartas antigas são "4" no TCGdex e as novas "004"; as duas formas valem. */
export const sameCardNumber = (a: string, b: string) => withoutZeros(a) === withoutZeros(b)
