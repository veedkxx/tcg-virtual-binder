import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraState = 'starting' | 'ready' | 'denied' | 'missing' | 'error'

export const ZOOMS = [1, 2, 3] as const
export type Zoom = (typeof ZOOMS)[number]
/**
 * Com 2x a carta enche a moldura a uns 20 cm. Mais perto que isso muitas câmeras não focam (nos
 * iPhone Pro, a menos de uns 15 cm).
 */
const DEFAULT_ZOOM: Zoom = 2

/** Controles que os tipos do TypeScript ainda não trazem; cada aparelho tem só alguns. */
type CameraControls = {
  zoom?: number
  focusMode?: string
  pointsOfInterest?: { x: number; y: number }[]
}
type CameraCapabilities = { zoom?: { min: number; max: number }; focusMode?: string[] }

const capabilitiesOf = (track: MediaStreamTrack) =>
  (track.getCapabilities?.() ?? {}) as CameraCapabilities
/** Um controle recusado não pode derrubar a câmera: segue sem ele. */
const control = (track: MediaStreamTrack, controls: CameraControls) =>
  track.applyConstraints({ advanced: [controls as MediaTrackConstraintSet] }).then(
    () => true,
    () => false,
  )

const openCamera = (deviceId?: string) =>
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
      // O máximo possível: com zoom, só o meio da imagem é lido.
      width: { ideal: 3840 },
      height: { ideal: 2160 },
    },
  })

const stop = (stream: MediaStream) => stream.getTracks().forEach((t) => t.stop())
const canAutofocus = (stream: MediaStream) =>
  stream.getVideoTracks().some((t) => capabilitiesOf(t).focusMode?.includes('continuous'))

/** Lentes traseiras (o Android lista cada uma como "camera2 0, facing back"). */
async function backLenses() {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((d) => d.kind === 'videoinput' && /facing back/i.test(d.label))
    .map((d) => d.deviceId)
}

/**
 * O Android pode abrir uma lente sem foco automático (ultra-wide, macro), que deixa o número
 * embaçado. Aí procura outra que tenha; sem nenhuma, fica com a primeira. Abre uma de cada vez:
 * muitos aparelhos não aceitam duas câmeras ligadas.
 */
async function openBestLens(cancelled: () => boolean) {
  const first = await openCamera()
  const lenses = await backLenses()
  const firstId = first.getVideoTracks()[0]?.getSettings().deviceId
  if (canAutofocus(first) || !lenses.some((id) => id !== firstId)) return { stream: first, lenses }
  stop(first)
  for (const id of lenses) {
    if (id === firstId || cancelled()) continue
    const stream = await openCamera(id).catch(() => null)
    if (!stream) continue
    if (canAutofocus(stream)) return { stream, lenses }
    stop(stream)
  }
  return { stream: await openCamera(firstId), lenses }
}

/** Liga a câmera traseira no <video> enquanto a tela estiver aberta. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const trackRef = useRef<MediaStreamTrack | null>(null)
  const [state, setState] = useState<CameraState>('starting')
  const [zoom, setZoom] = useState<Zoom>(DEFAULT_ZOOM)
  /** Parte do zoom que a câmera não faz: o app amplia a imagem. */
  const [digitalZoom, setDigitalZoom] = useState<number>(DEFAULT_ZOOM)
  const [lenses, setLenses] = useState<string[]>([])
  /** Lente escolhida à mão; null = o app escolhe. */
  const [chosen, setChosen] = useState<string | null>(null)
  /** Zoom em que a câmera abriu (nem sempre é 1). */
  const baseZoom = useRef(1)

  useEffect(() => {
    let stream: MediaStream | null = null
    let closed = false

    const start = async () => {
      setState('starting')
      // Sem HTTPS (ou em navegador antigo) mediaDevices nem existe.
      if (!navigator.mediaDevices?.getUserMedia) return setState('missing')
      try {
        if (chosen) stream = await openCamera(chosen)
        else {
          const best = await openBestLens(() => closed)
          stream = best.stream
          if (!closed) setLenses(best.lenses)
        }
        const video = videoRef.current
        const track = stream.getVideoTracks()[0]
        if (closed || !video || !track) return stop(stream)
        track.addEventListener('ended', () => setState('error'))
        trackRef.current = track
        baseZoom.current = (track.getSettings() as CameraControls).zoom ?? 1
        if (capabilitiesOf(track).focusMode?.includes('continuous')) {
          await control(track, { focusMode: 'continuous' })
        }
        video.srcObject = stream
        await video.play()
        if (!closed) setState('ready')
      } catch (err) {
        if (closed) return
        const name = (err as DOMException).name
        setState(
          name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'error',
        )
      }
    }
    void start()

    return () => {
      closed = true
      trackRef.current = null
      if (stream) stop(stream)
    }
  }, [chosen])

  // O zoom da própria câmera tem mais detalhe; o que ela não alcançar é ampliado pelo app.
  useEffect(() => {
    const track = trackRef.current
    if (state !== 'ready' || !track) return
    let stale = false
    const apply = async () => {
      const max = capabilitiesOf(track).zoom?.max
      const native = max ? Math.min(zoom, Math.max(1, max / baseZoom.current)) : 1
      const applied = max ? await control(track, { zoom: baseZoom.current * native }) : false
      if (!stale) setDigitalZoom(applied ? zoom / native : zoom)
    }
    void apply()
    return () => {
      stale = true
    }
  }, [state, zoom])

  /** Refaz o foco no meio da imagem, onde o aparelho deixar; depois volta ao automático. */
  const refocus = useCallback(async () => {
    const track = trackRef.current
    const modes = track ? (capabilitiesOf(track).focusMode ?? []) : []
    if (!track || !modes.includes('single-shot')) return
    const center = [{ x: 0.5, y: 0.5 }]
    const focused =
      (await control(track, { focusMode: 'single-shot', pointsOfInterest: center })) ||
      (await control(track, { focusMode: 'single-shot' }))
    if (!focused || !modes.includes('continuous')) return
    setTimeout(() => void control(track, { focusMode: 'continuous' }), 2500)
  }, [])

  const nextLens = () => {
    const current = trackRef.current?.getSettings().deviceId ?? chosen ?? ''
    setChosen(lenses[(lenses.indexOf(current) + 1) % lenses.length] ?? null)
  }

  return {
    videoRef,
    nextLens: lenses.length > 1 ? nextLens : null,
    state,
    zoom,
    setZoom,
    digitalZoom,
    refocus,
  }
}
