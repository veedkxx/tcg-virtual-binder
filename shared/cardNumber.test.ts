import { describe, expect, it } from 'vitest'
import { cardNumberLabel, findCardNumbers, sameCardNumber } from './cardNumber.js'

const labels = (text: string) => findCardNumbers(text).map(cardNumberLabel)

describe('findCardNumbers', () => {
  it('acha o número no meio do texto lido', () => {
    expect(findCardNumbers('G SVI PT 025/198 ●\n©2023 Pokémon')).toEqual([
      { number: '025', total: 198, setId: null },
    ])
    expect(labels('ILLUS. MITSUHIRO ARITA 4 / 102')).toEqual(['4/102'])
    expect(labels('228/182')).toEqual(['228/182'])
  })

  it('aceita galerias com letras no número', () => {
    expect(findCardNumbers('TG05/TG30')).toEqual([{ number: 'TG05', total: 30, setId: null }])
    expect(findCardNumbers('SV001/SV122')).toEqual([{ number: 'SV001', total: 122, setId: null }])
  })

  it('reconhece promos sem total', () => {
    expect(findCardNumbers('D SWSH050')).toEqual([
      { number: 'SWSH050', total: null, setId: 'swshp' },
    ])
    expect(findCardNumbers('svp pt 085')).toEqual([{ number: '085', total: null, setId: 'svp' }])
    expect(labels('svp pt 085')).toEqual(['SVP 085'])
  })

  it('ignora o que não é número de carta e não repete', () => {
    expect(findCardNumbers('©1995, 96, 98 Nintendo 2023 HP 120 000/198')).toEqual([])
    expect(findCardNumbers('1025/198 025/1985')).toEqual([])
    expect(labels('025/198 025/198')).toEqual(['025/198'])
  })
})

it('sameCardNumber ignora zeros à esquerda, mas não o prefixo', () => {
  expect(sameCardNumber('004', '4')).toBe(true)
  expect(sameCardNumber('TG05', 'tg5')).toBe(true)
  expect(sameCardNumber('TG05', '05')).toBe(false)
  expect(sameCardNumber('100', '1')).toBe(false)
})
