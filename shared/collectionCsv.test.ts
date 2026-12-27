import { describe, expect, it } from 'vitest'
import { collectionToCsv, parseCollectionCsv } from './collectionCsv.js'
import type { CollectionItem } from './schemas.js'

const item = (over: Partial<CollectionItem> = {}): CollectionItem => ({
  id: 1,
  cardId: 'sv09-001',
  language: 'pt',
  variant: 'normal',
  condition: 'NM',
  quantity: 1,
  category: 'Pokémon',
  types: ['Planta'],
  illustrator: 'Alguém',
  name: 'Caterpie',
  imageUrl: null,
  setId: 'sv09',
  setName: 'Amigos de Jornada',
  localId: '001',
  rarity: 'Comum',
  binderCount: 0,
  createdAt: '',
  updatedAt: '',
  ...over,
})

describe('CSV da coleção', () => {
  it('exportar e importar devolve as mesmas cópias', () => {
    const items = [
      item({ name: 'Nome; com "aspas"\ne quebra', quantity: 3 }),
      item({ cardId: 'base1-4', language: 'en', variant: 'holo~shadowless@1st-edition' }),
      item({ variant: 'reverse:pokeball', condition: 'DMG', illustrator: null }),
    ]
    const { copies, problems } = parseCollectionCsv(collectionToCsv(items), 'pt')
    expect(problems).toEqual([])
    expect(copies).toMatchObject(
      items.map(({ cardId, language, variant, condition, quantity }) => ({
        cardId,
        language,
        variant,
        condition,
        quantity,
      })),
    )
    // A quebra de linha dentro das aspas conta para o número da linha.
    expect(copies.map((c) => c.line)).toEqual([2, 4, 5])
  })

  it('texto que viraria fórmula na planilha sai neutralizado', () => {
    expect(collectionToCsv([item({ name: '=1+1' })])).toContain(";'=1+1;")
  })

  it('aceita vírgula ou tab, nomes em português e campos vazios', () => {
    const csv =
      'Quantidade,ID carta,Idioma,Variante,Condição\n2,sv09-001,Inglês,Reverse Holo,pouco jogada\n'
    expect(parseCollectionCsv(csv, 'pt').copies).toMatchObject([
      { cardId: 'sv09-001', language: 'en', variant: 'reverse', condition: 'LP', quantity: 2 },
    ])
    expect(parseCollectionCsv('id\tidioma\nsv09-001\t\n', 'es').copies).toEqual([
      {
        line: 2,
        cardId: 'sv09-001',
        language: 'es',
        variant: undefined,
        condition: 'NM',
        quantity: 1,
      },
    ])
  })

  it('soma linhas da mesma cópia e aponta a linha com problema', () => {
    const { copies, problems } = parseCollectionCsv(
      'id_carta;idioma;variante;condicao;quantidade\n' +
        'a-1;pt;normal;NM;2\n\na-1;pt;normal;NM;3\n' +
        'a-2;xx;;;\na-3;;brilhante;;\na-4;;;ruim;\na-5;;;;0\n;;;;1\n',
      'pt',
    )
    expect(copies).toMatchObject([{ cardId: 'a-1', quantity: 5, line: 2 }])
    expect(problems.map((p) => p.line)).toEqual([5, 6, 7, 8, 9])
  })

  it('sem a coluna do id, explica o que falta', () => {
    expect(parseCollectionCsv('nome;qtd\nPikachu;1\n', 'pt').problems).toEqual([
      { line: 1, message: 'Falta a coluna id_carta.' },
    ])
    expect(parseCollectionCsv('', 'pt').problems).toHaveLength(1)
  })
})
