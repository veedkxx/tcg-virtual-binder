/** Contas de imagem do scanner, sem DOM (testáveis fora do navegador). */

/** Retângulo em frações (0 a 1) da carta: x, y, largura e altura. */
export type Region = readonly [x: number, y: number, width: number, height: number]

/** Proporção de uma carta (63 x 88 mm). */
export const CARD_RATIO = 63 / 88
/** Quanto da área da câmera a moldura ocupa (a sobra ajuda a enquadrar). */
export const FRAME_SCALE = 0.9

/**
 * Onde está a moldura dentro do quadro da câmera. A tela mostra o vídeo com `object-cover` numa
 * área com a proporção da carta, então as sobras laterais (ou de cima e baixo) ficam de fora. `zoom`
 * é a ampliação feita na tela.
 */
export function cardRect(videoWidth: number, videoHeight: number, zoom = 1) {
  const visibleWidth = Math.min(videoWidth, videoHeight * CARD_RATIO)
  const width = (visibleWidth * FRAME_SCALE) / zoom
  const height = width / CARD_RATIO
  return { x: (videoWidth - width) / 2, y: (videoHeight - height) / 2, width, height }
}

export type Treatment = 'contrast' | 'binary'

/**
 * Prepara a faixa do número para a leitura, comparando cada ponto com a média em volta: apaga o
 * fundo colorido e o brilho, que mudam de carta para carta. `contrast` mantém tons de cinza e
 * `binary` deixa só preto e branco; cada um lê cartas que o outro erra. `radius` é o alcance da média.
 */
export function prepareText(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  treatment: Treatment,
  radius = Math.max(1, Math.round(height / 3)),
): Uint8ClampedArray {
  const gray = new Float64Array(width * height)
  let min = 255
  let max = 0
  for (let i = 0; i < gray.length; i++) {
    const v = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!
    gray[i] = v
    min = Math.min(min, v)
    max = Math.max(max, v)
  }
  const scale = 255 / Math.max(max - min, 1)

  // Soma acumulada: a média de qualquer janela sai com 4 leituras.
  const sums = new Float64Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      gray[y * width + x] = (gray[y * width + x]! - min) * scale
      row += gray[y * width + x]!
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row
    }
  }

  const out = new Uint8ClampedArray(rgba.length)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius) * (width + 1)
    const bottom = Math.min(height, y + radius + 1) * (width + 1)
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius)
      const right = Math.min(width, x + radius + 1)
      const area = ((bottom - top) / (width + 1)) * (right - left)
      const mean =
        (sums[bottom + right]! - sums[top + right]! - sums[bottom + left]! + sums[top + left]!) /
        area
      const diff = gray[y * width + x]! - mean
      const v = treatment === 'binary' ? (diff < -12 ? 0 : 255) : 188 + diff * 2
      const i = (y * width + x) * 4
      out[i] = out[i + 1] = out[i + 2] = v
      out[i + 3] = 255
    }
  }
  return out
}

const GRID_X = 16
const GRID_Y = 22
/** Tamanho em que a imagem é desenhada antes do resumo (múltiplo da grade). */
export const PRINT_WIDTH = GRID_X * 8
export const PRINT_HEIGHT = GRID_Y * 8

/** Resumo da imagem: cor média em uma grade de 16 x 22, sem o tom geral da luz. */
export function fingerprint(rgba: Uint8ClampedArray): Float64Array {
  const cells = new Float64Array(GRID_X * GRID_Y * 3)
  for (let y = 0; y < PRINT_HEIGHT; y++) {
    for (let x = 0; x < PRINT_WIDTH; x++) {
      const cell = ((y >> 3) * GRID_X + (x >> 3)) * 3
      const i = (y * PRINT_WIDTH + x) * 4
      for (let c = 0; c < 3; c++) cells[cell + c]! += rgba[i + c]! / 64
    }
  }
  for (let c = 0; c < 3; c++) {
    let sum = 0
    for (let i = c; i < cells.length; i += 3) sum += cells[i]!
    const mean = sum / (GRID_X * GRID_Y)
    for (let i = c; i < cells.length; i += 3) cells[i]! -= mean
  }
  return cells
}

/** Semelhança entre dois resumos: 1 = igual, perto de 0 = nada a ver. */
export function similarity(a: Float64Array, b: Float64Array): number {
  let ab = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.length; i++) {
    ab += a[i]! * b[i]!
    aa += a[i]! ** 2
    bb += b[i]! ** 2
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0
}
