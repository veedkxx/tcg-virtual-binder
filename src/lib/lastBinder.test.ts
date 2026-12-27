import { describe, expect, it } from 'vitest'
import { parseLastBinder, splitLastBinder } from './lastBinder'

const binders = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

describe('splitLastBinder', () => {
  it('destaca o último aberto e deixa os outros na ordem', () => {
    expect(splitLastBinder(binders, { userId: 'u', binderId: 'b' }, 'u')).toEqual({
      featured: { id: 'b' },
      opened: true,
      others: [{ id: 'a' }, { id: 'c' }],
    })
  })

  it('usa o primeiro quando não há registro, é de outra conta ou o binder foi apagado', () => {
    for (const last of [
      null,
      { userId: 'outro', binderId: 'b' },
      { userId: 'u', binderId: 'apagado' },
    ]) {
      const r = splitLastBinder(binders, last, 'u')
      expect(r.featured).toEqual({ id: 'a' })
      expect(r.opened).toBe(false)
      expect(r.others).toHaveLength(2)
    }
  })

  it('aceita a lista vazia', () => {
    expect(splitLastBinder([], null, 'u')).toEqual({ featured: null, opened: false, others: [] })
  })
})

describe('parseLastBinder', () => {
  it('ignora valores fora do formato', () => {
    expect(parseLastBinder({ userId: 'u', binderId: 'b' })).toEqual({ userId: 'u', binderId: 'b' })
    for (const bad of [undefined, null, 'b', { userId: 'u' }, { userId: 1, binderId: 'b' }]) {
      expect(parseLastBinder(bad)).toBeNull()
    }
  })
})
