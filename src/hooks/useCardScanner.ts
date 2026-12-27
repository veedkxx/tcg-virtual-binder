import { useEffect, useRef, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { cardNumberLabel, type CardNumber } from '../../shared/cardNumber'
import type { Language } from '../../shared/languages'
import type { NumberedCard } from '../../shared/schemas'
import { api } from '@/lib/api'
import { similarity } from '@/lib/scanImage'
import {
  captureCard,
  createCardReader,
  fingerprintOf,
  fingerprintOfUrl,
  fingerprintsOfPhoto,
  openPhoto,
  type CardReader,
} from '@/lib/scanReader'
import { useUiStore } from '@/store/ui'

export interface ScanResult {
  number: CardNumber
  /** A mais parecida com a imagem da câmera primeiro. Nunca vazio. */
  cards: NumberedCard[]
}

/**
 * Um número lido errado pode existir no catálogo, então a imagem também conta: quase igual,
 * confirma na hora; senão, as leituras repetidas do mesmo número somam até `ENOUGH`. Medido com 27
 * cartas: a certa passa de 0,9 bem enquadrada (0,3 a 0,7 se torta); a errada chegou a 0,82.
 */
const SURE_SIMILARITY = 0.85
const ENOUGH = 1.5
const MIN_SCORE = 0.3
/** Carta sem imagem no catálogo: três leituras iguais. */
const NO_IMAGE_SCORE = 0.5
/** Abaixo disto, a carta que acabou de ser lida já saiu da frente da câmera. */
const SAME_CARD_SIMILARITY = 0.4
/** Pausa entre leituras, para o aparelho não esquentar. */
const PAUSE_MS = 150
/** Depois de tantas leituras sem nada, a tela dá dicas de enquadramento. */
const TRIES_BEFORE_TIPS = 12

/** Cartas com o número, no idioma escolhido. Usada pela câmera e pela digitação. */
export function useFindByNumber() {
  const qc = useQueryClient()
  const language = useUiStore((s) => s.language)
  return (number: CardNumber) => fetchByNumber(qc, number, language)
}

const fetchByNumber = async (
  qc: ReturnType<typeof useQueryClient>,
  number: CardNumber,
  language: Language,
) => {
  const { items } = await qc.fetchQuery({
    queryKey: ['cards', 'by-number', language, cardNumberLabel(number)],
    queryFn: () => api.findCardsByNumber(number, language),
    staleTime: 60 * 60_000,
  })
  return items
}

/** Cartas com o número, a mais parecida com a imagem primeiro. */
async function rankCards(cards: NumberedCard[], seen: Float64Array[]) {
  const scored = await Promise.all(
    cards.map(async (card) => {
      const print = await fingerprintOfUrl(card.imageUrl)
      return {
        card,
        score: print ? Math.max(...seen.map((s) => similarity(s, print))) : NO_IMAGE_SCORE,
      }
    }),
  )
  return scored.sort((a, b) => b.score - a.score)
}

/** Lê a câmera sem parar enquanto `active`, até reconhecer uma carta do catálogo. */
export function useCardScanner(
  videoRef: RefObject<HTMLVideoElement | null>,
  zoom: number,
  active: boolean,
  onFound: (result: ScanResult) => void,
) {
  const qc = useQueryClient()
  const language = useUiStore((s) => s.language)
  const [reader, setReader] = useState<CardReader | null>(null)
  const [failed, setFailed] = useState(false)
  const [struggling, setStruggling] = useState(false)
  const [offline, setOffline] = useState(false)
  const [sameCard, setSameCard] = useState(false)
  /** Última carta reconhecida: não vale de novo enquanto não sair da frente da câmera. */
  const last = useRef<{ label: string; print: Float64Array } | null>(null)
  const found = useRef(onFound)
  const zoomRef = useRef(zoom)
  useEffect(() => {
    found.current = onFound
    zoomRef.current = zoom
  })

  useEffect(() => {
    let closed = false
    let created: CardReader | null = null
    createCardReader().then(
      (r) => {
        created = r
        if (closed) r.close()
        else setReader(r)
      },
      () => !closed && setFailed(true),
    )
    return () => {
      closed = true
      created?.close()
    }
  }, [])

  useEffect(() => {
    if (!active || !reader) return
    let stopped = false
    const points = new Map<string, number>()
    setStruggling(false)
    setSameCard(false)

    /** Reconheceu? Devolve as cartas, a mais parecida primeiro; null = continuar lendo. */
    const check = async (number: CardNumber, seen: Float64Array) => {
      const cards = await fetchByNumber(qc, number, language)
      if (cards.length === 0) return null
      const scored = await rankCards(cards, [seen])
      const best = scored[0]!.score
      const label = cardNumberLabel(number)
      const total = (points.get(label) ?? 0) + Math.max(best, MIN_SCORE)
      points.set(label, total)
      return best >= SURE_SIMILARITY || total >= ENOUGH ? scored.map((s) => s.card) : null
    }

    const loop = async () => {
      for (let attempt = 0; !stopped; attempt++) {
        const video = videoRef.current
        if (video && video.videoWidth > 0 && !document.hidden) {
          try {
            const photo = captureCard(video, zoomRef.current)
            const seen = fingerprintOf(photo)
            if (last.current && similarity(seen, last.current.print) < SAME_CARD_SIMILARITY) {
              last.current = null
              setSameCard(false)
            }
            for (const number of await reader.read(photo, attempt)) {
              if (stopped) return
              const label = cardNumberLabel(number)
              if (label === last.current?.label) {
                setSameCard(true)
                continue
              }
              const cards = await check(number, seen)
              if (stopped) return
              setOffline(false)
              if (!cards) continue
              last.current = { label, print: seen }
              return found.current({ number, cards })
            }
          } catch {
            // Consulta que falhou (sem conexão, TCGdex fora): avisa e segue tentando.
            if (!stopped) setOffline(true)
          }
          if (!stopped && attempt === TRIES_BEFORE_TIPS) setStruggling(true)
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
      }
    }
    void loop()
    return () => {
      stopped = true
    }
  }, [active, reader, language, qc, videoRef])

  /** Lê uma foto tirada com a câmera do aparelho; null = nenhum número do catálogo nela. */
  const readPhoto = async (file: Blob): Promise<ScanResult | null> => {
    if (!reader) return null
    const photo = await openPhoto(file)
    const seen = fingerprintsOfPhoto(photo)
    for await (const numbers of reader.readPhoto(photo)) {
      for (const number of numbers) {
        const cards = await fetchByNumber(qc, number, language)
        if (cards.length === 0) continue
        return { number, cards: (await rankCards(cards, seen)).map((s) => s.card) }
      }
    }
    return null
  }

  return { readPhoto, loading: !reader && !failed, failed, struggling, offline, sameCard }
}
