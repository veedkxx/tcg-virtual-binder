import { useEffect, useRef, useState } from 'react'

export type CameraState = 'starting' | 'ready' | 'denied' | 'missing' | 'error'

/** Liga a câmera traseira no <video> enquanto a tela estiver aberta. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<CameraState>('starting')

  useEffect(() => {
    let stream: MediaStream | null = null
    let closed = false

    const start = async () => {
      // Sem HTTPS (ou em navegador antigo) mediaDevices nem existe.
      if (!navigator.mediaDevices?.getUserMedia) return setState('missing')
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        })
        const video = videoRef.current
        if (closed || !video) return stream.getTracks().forEach((t) => t.stop())
        stream.getVideoTracks()[0]?.addEventListener('ended', () => setState('error'))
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
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return { videoRef, state }
}
