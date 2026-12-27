import type { Worker } from 'tesseract.js'
import { findCardNumbers, type CardNumber } from '../../shared/cardNumber'
import { proxied } from '@/lib/images'
import {
  CARD_RATIO,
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
export function captureCard(video: HTMLVideoElement, zoom: number): HTMLCanvasElement {
  const { x, y, width, height } = cardRect(video.videoWidth, video.videoHeight, zoom)
  const { canvas, ctx } = newCanvas(width, height)
  ctx.drawImage(video, x, y, width, height, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Recorta um pedaço da imagem, amplia para `width` e prepara para a leitura. */
function prepared(
  source: HTMLCanvasElement,
  [x, y, w, h]: Region,
  width: number,
  treatment: Treatment,
  radius?: number,
) {
  const height = Math.round((width * h * source.height) / (w * source.width))
  const { canvas, ctx } = newCanvas(width + MARGIN * 2, height + MARGIN * 2)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    source,
    x * source.width,
    y * source.height,
    w * source.width,
    h * source.height,
    MARGIN,
    MARGIN,
    width,
    height,
  )
  const area = ctx.getImageData(MARGIN, MARGIN, width, height)
  area.data.set(prepareText(area.data, width, height, treatment, radius))
  ctx.putImageData(area, MARGIN, MARGIN)
  return canvas
}

/** Largura (px) em que uma foto é lida: com a carta ocupando de 50% a 100% dela. */
const PHOTO_WIDTH = 3000
/** Faixas da foto, de baixo para cima (o número costuma estar perto do fim da carta). */
const PHOTO_BANDS: Region[] = [
  [0, 0.72, 1, 0.2],
  [0, 0.55, 1, 0.2],
  [0, 0.8, 1, 0.2],
  [0, 0.38, 1, 0.2],
]
/** Alcance da média numa foto: um pouco mais que a altura do número. */
const PHOTO_RADIUS = 45

/** Abre a foto já na posição certa; fotos enormes são reduzidas para caber na memória. */
export async function openPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, PHOTO_WIDTH / img.naturalWidth)
    const { canvas, ctx } = newCanvas(img.naturalWidth * scale, img.naturalHeight * scale)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

export interface CardReader {
  /** Números que parecem de carta. `attempt` alterna o jeito de ler a cada quadro. */
  read(card: HTMLCanvasElement, attempt: number): Promise<CardNumber[]>
  /** Procura números na foto inteira, faixa por faixa, para parar assim que a carta aparecer. */
  readPhoto(photo: HTMLCanvasElement): AsyncGenerator<CardNumber[]>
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

  const numbersIn = async (image: HTMLCanvasElement) =>
    findCardNumbers((await worker.recognize(image)).data.text)

  return {
    async read(card, attempt) {
      const pass = PASSES[attempt % PASSES.length]!
      const found: CardNumber[] = []
      for (const region of pass.regions) {
        const width = Math.round(region[2] * READ_WIDTH)
        found.push(...(await numbersIn(prepared(card, region, width, pass.treatment))))
      }
      return found
    },
    async *readPhoto(photo) {
      for (const band of PHOTO_BANDS) {
        for (const treatment of ['contrast', 'binary'] as const) {
          yield await numbersIn(prepared(photo, band, PHOTO_WIDTH, treatment, PHOTO_RADIUS))
        }
      }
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

/** Não dá para saber onde a carta está na foto: um resumo para cada tamanho provável, no meio. */
export function fingerprintsOfPhoto(photo: HTMLCanvasElement): Float64Array[] {
  const widest = Math.min(photo.width, photo.height * CARD_RATIO)
  return [0.5, 0.6, 0.7, 0.8, 0.9, 1].map((size) => {
    const width = widest * size
    const height = width / CARD_RATIO
    const { canvas, ctx } = newCanvas(width, height)
    ctx.drawImage(photo, (width - photo.width) / 2, (height - photo.height) / 2)
    return fingerprintOf(canvas)
  })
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
