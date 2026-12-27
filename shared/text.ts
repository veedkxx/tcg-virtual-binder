/** Texto para comparar ou filtrar: sem acentos, minúsculo e sem espaços nas pontas. */
export const normalizeText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()

/** "025" < "100" < "TG01": números primeiro, em ordem numérica. */
export const compareNumbers = (a: string | null, b: string | null) =>
  (a ?? '').localeCompare(b ?? '', 'pt', { numeric: true })

/** Id da coleção a partir do id da carta ("sv03.5-001" → "sv03.5"); null se não bater. */
export const setIdOfCard = (cardId: string, localId: string) =>
  cardId.endsWith(`-${localId}`) ? cardId.slice(0, -localId.length - 1) : null
