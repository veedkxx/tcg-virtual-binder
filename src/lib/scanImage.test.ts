import { describe, expect, it } from 'vitest'
import {
  CARD_RATIO,
  PRINT_HEIGHT,
  PRINT_WIDTH,
  cardRect,
  fingerprint,
  prepareText,
  similarity,
} from './scanImage.js'

const image = (w: number, h: number, pixel: (x: number, y: number) => number[]) => {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out.set([...pixel(x, y), 255], (y * w + x) * 4)
  }
  return out
}

describe('cardRect', () => {
  it('fica centralizada, com a proporção da carta e dentro do quadro', () => {
    for (const [w, h] of [
      [1080, 1920],
      [1920, 1080],
    ] as const) {
      const r = cardRect(w, h)
      expect(r.width / r.height).toBeCloseTo(CARD_RATIO)
      expect(r.x * 2 + r.width).toBeCloseTo(w)
      expect(r.y * 2 + r.height).toBeCloseTo(h)
      expect(r.x).toBeGreaterThan(0)
      expect(r.y).toBeGreaterThan(0)
    }
  })

  it('com zoom, pega só o meio', () => {
    const near = cardRect(1080, 1920)
    const zoomed = cardRect(1080, 1920, 2)
    expect(zoomed.width).toBeCloseTo(near.width / 2)
    expect(zoomed.x + zoomed.width / 2).toBeCloseTo(540)
    expect(zoomed.y + zoomed.height / 2).toBeCloseTo(960)
  })
})

it('prepareText separa texto escuro do fundo mesmo com a luz variando', () => {
  // Fundo de 80 a 200 da esquerda para a direita; "texto" 40 abaixo do fundo em volta.
  const isText = (x: number, y: number) => x % 20 < 3 && y > 8 && y < 22
  const bg = (x: number) => 80 + x
  const out = prepareText(
    image(120, 30, (x, y) => Array(3).fill(bg(x) - (isText(x, y) ? 40 : 0))),
    120,
    30,
    'binary',
  )
  const at = (x: number, y: number) => out[(y * 120 + x) * 4]
  expect(at(21, 15)).toBe(0)
  expect(at(101, 15)).toBe(0)
  expect(at(30, 15)).toBe(255)
  expect(at(110, 15)).toBe(255)
})

describe('fingerprint e similarity', () => {
  const art = (x: number, y: number) => [x + 40, y, (x * y) % 200]
  const print = (pixel: (x: number, y: number) => number[]) =>
    fingerprint(image(PRINT_WIDTH, PRINT_HEIGHT, pixel))

  it('a mesma carta em luz mais fraca e amarelada continua parecida', () => {
    const [r, g, b] = [0.8, 0.7, 0.5]
    const dim = print((x, y) => art(x, y).map((v, c) => v * [r, g, b][c]! + 15))
    expect(similarity(print(art), dim)).toBeGreaterThan(0.9)
  })

  it('outra arte fica longe', () => {
    const other = print((x, y) => [200 - x, 180 - y, 90])
    expect(similarity(print(art), other)).toBeLessThan(0.2)
  })
})
