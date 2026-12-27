import type { Worker } from 'tesseract.js'
import { findCardNumbers, type CardNumber } from '../../shared/cardNumber'
import { proxied } from '@/lib/images'
import {
  PRINT_HEIGHT,
  PRINT_WIDTH,
  cardRect,
  fingerprint,
  prepareText,
  type Region,
  type Treatment,
} from '@/lib/scanImage'

/**
 * Onde o número fica: embaixo à esquerda nas cartas novas (Sol e Lua em diante) e à direita nas
 * antigas. Cada passada usa uma folga e um tratamento; juntas leem mais cartas do que qualquer uma.
 */
const PASSES: { treatment: Treatment; regions: Region[] }[] = [
  {
    treatment: 'contrast',
    regions: [
      [0.05, 0.935, 0.33, 0.04],
      [0.72, 0.94, 0.26, 0.05],
    ],
  },
  {
    treatment: 'binary',
    regions: [
      [0.03, 0.92, 0.38, 0.065],
      [0.66, 0.92, 0.33, 0.075],
    ],
  },
  // Cartas de 2004 a 2010: número pequeno e apagado, só sai com o recorte bem justo.
  { treatment: 'contrast', regions: [[0.75, 0.95, 0.2, 0.035]] },
  { treatment: 'binary', regions: [[0.75, 0.95, 0.2, 0.035]] },
]

/** Largura (px) que a carta inteira teria na imagem lida; o número fica com uns 40 px de altura. */
const READ_WIDTH = 2400
const MARGIN = 20

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas indisponível.')
  return { canvas, ctx }
}

/** Recorta a carta (o que está na moldura) do quadro atual da câmera. */
export function captureCard(video: HTMLVideoElement): HTMLCanvasElement {
  const { x, y, width, height } = cardRect(video.videoWidth, video.videoHeight)
  const { canvas, ctx } = newCanvas(width, height)
  ctx.drawImage(video, x, y, width, height, 0, 0, canvas.width, canvas.height)
  return canvas
}

function textStrip(card: HTMLCanvasElement, [x, y, w, h]: Region, treatment: Treatment) {
  const width = Math.round(w * READ_WIDTH)
  const height = Math.round((h * READ_WIDTH * card.height) / card.width)
  const { canvas, ctx } = newCanvas(width + MARGIN * 2, height + MARGIN * 2)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    card,
    x * card.width,
    y * card.height,
    w * card.width,
    h * card.height,
    MARGIN,
    MARGIN,
    width,
    height,
  )
  const strip = ctx.getImageData(MARGIN, MARGIN, width, height)
  strip.data.set(prepareText(strip.data, width, height, treatment))
  ctx.putImageData(strip, MARGIN, MARGIN)
  return canvas
}

export interface CardReader {
  /** Números que parecem de carta. `attempt` alterna o jeito de ler a cada quadro. */
  read(card: HTMLCanvasElement, attempt: number): Promise<CardNumber[]>
  close(): void
}

/**
 * Prepara o leitor de texto (Tesseract, roda no aparelho: a imagem da câmera não sai dele). São
 * uns 7 MB, servidos pelo próprio app e baixados só ao abrir o scanner.
 */
export async function createCardReader(): Promise<CardReader> {
  const [{ createWorker, OEM, PSM }, workerPath, corePath, dataPath] = await Promise.all([
    import('tesseract.js').then((m) => m.default ?? m),
    import('tesseract.js/dist/worker.min.js?url').then((m) => m.default),
    import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url').then((m) => m.default),
    import('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url').then((m) => m.default),
  ])
  const absolute = (path: string) => new URL(path, window.location.origin).href
  const worker = await new Promise<Worker>((resolve, reject) => {
    createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: absolute(workerPath),
      corePath: absolute(corePath),
      // A biblioteca acrescenta "/eng.traineddata.gz" ao endereço, mas no build o arquivo tem hash
      // no nome; depois do "?" o acréscimo não muda nada.
      langPath: `${absolute(dataPath)}?`,
      workerBlobURL: false,
      cacheMethod: 'none',
      // Se o arquivo de idioma falha, createWorker nunca responde: só este aviso chega.
      errorHandler: reject,
    }).then(resolve, reject)
  })
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    tessedit_char_whitelist: '0123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZ ',
    user_defined_dpi: '300',
  })

  return {
    async read(card, attempt) {
      const pass = PASSES[attempt % PASSES.length]!
      const found: CardNumber[] = []
      for (const region of pass.regions) {
        const { data: result } = await worker.recognize(textStrip(card, region, pass.treatment))
        found.push(...findCardNumbers(result.text))
      }
      return found
    },
    close: () => void worker.terminate(),
  }
}

export function fingerprintOf(source: CanvasImageSource): Float64Array {
  const { ctx } = newCanvas(PRINT_WIDTH, PRINT_HEIGHT)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, PRINT_WIDTH, PRINT_HEIGHT)
  return fingerprint(ctx.getImageData(0, 0, PRINT_WIDTH, PRINT_HEIGHT).data)
}

/** Resumo da imagem do catálogo; null se a carta não tem imagem ou ela não carregou. */
export async function fingerprintOfUrl(src: string | null): Promise<Float64Array | null> {
  const url = proxied(src)
  // De outro domínio, o navegador não deixa ler os pontos da imagem.
  if (!url?.startsWith('/')) return null
  const img = new Image()
  img.src = url
  try {
    await img.decode()
    return fingerprintOf(img)
  } catch {
    return null
  }
}
