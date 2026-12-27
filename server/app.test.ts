import { rmSync } from 'node:fs'
import http from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Variant } from '../shared/copies.js'
import type { Language } from '../shared/languages.js'
import type { BinderDetail, BinderSummary, CardDetail, SetDetail } from '../shared/schemas.js'
import { createApp } from './app.js'
import { createDb } from './db/client.js'
import {
  binderSlots,
  binders,
  collectionItems,
  sessions,
  users,
  wishlistItems,
} from './db/schema.js'
import { AppError } from './errors.js'
import { safeReturnTo } from './routes/auth.js'
import type { GoogleProfile, GoogleProvider } from './services/google.js'
import type { CardsProvider } from './services/tcgdex.js'

// Requer as migrations geradas: `npm run db:generate` (pasta ./drizzle).

// Ids terminados em "-holo" só existem em holo; o resto em normal e reverse. No set falso,
// sv09-011 (secreta) é só holo e sv09-005 tem uma holo carimbada, que não sai em booster.
const variantsOf = (id: string): { all: Variant[]; booster: Variant[] } =>
  id.endsWith('-holo') || id === 'sv09-011'
    ? { all: ['holo'], booster: ['holo'] }
    : id === 'sv09-005'
      ? {
          all: ['normal', 'reverse', 'holo:cosmos@player-rewards-program'],
          booster: ['normal', 'reverse'],
        }
      : { all: ['normal', 'reverse'], booster: ['normal', 'reverse'] }

const fakeCard = (id: string, language: Language = 'pt'): CardDetail => ({
  id,
  localId: '25',
  name: 'Pikachu',
  language,
  imageUrl: `https://assets.example/${id}/low.webp`,
  imageHighUrl: `https://assets.example/${id}/high.webp`,
  // Em inglês o TCGdex devolve os nomes em inglês; a coleção guarda em português.
  category: language === 'en' ? 'Pokemon' : 'Pokémon',
  rarity: 'Comum',
  illustrator: 'Alguém',
  hp: 60,
  types: language === 'en' ? ['Lightning'] : ['Elétrico'],
  description: null,
  variants: variantsOf(id).all,
  boosterVariants: variantsOf(id).booster,
  set: { id: 'base1', name: 'Base Set', logoUrl: null, cardCount: 102 },
})

// Coleção falsa com 12 cartas (2 páginas de binder): sv09-001 … sv09-012.
const fakeSet: SetDetail = {
  id: 'sv09',
  name: 'Amigos de Jornada',
  logoUrl: 'https://assets.example/sv09/logo.webp',
  symbolUrl: null,
  cardCount: 12,
  officialCount: 10,
  cards: Array.from({ length: 12 }, (_, i) => {
    const localId = String(i + 1).padStart(3, '0')
    return { id: `sv09-${localId}`, localId, name: `Carta ${localId}`, imageUrl: null }
  }),
}

let tcgdexUp = true

// Busca falsa por "Pikachu": duas coleções (base1 é a mais antiga). `newPikachu` simula uma
// carta lançada depois de o binder ser criado.
let newPikachu = false
const brief = (id: string, localId: string, name: string) => ({ id, localId, name, imageUrl: null })
const pikachuCards = () => [
  brief('sv09-025', '025', 'Pikachu'),
  brief('base1-58', '58', 'Pikachu'),
  brief('sv09-030', '030', 'Pikachu ex'),
  brief('base1-25', '25', 'Pikachu e Zekrom GX'),
  ...(newPikachu ? [brief('sv09-099', '099', 'Pikachu V')] : []),
]
const aritaCards = [brief('base1-4', '4', 'Charizard'), brief('sv09-001', '001', 'Carta 001')]
/** Cartas que o TCGdex falso passa a responder 404 (para testar cartas que sumiram). */
const gone = new Set<string>()

const cards: CardsProvider = {
  async search({ page, pageSize }) {
    return {
      items: [{ id: 'base1-25', localId: '25', name: 'Pikachu', imageUrl: null }],
      page,
      pageSize,
      hasMore: false,
    }
  },
  async get({ id, lang }) {
    if (id === 'missing' || gone.has(id)) {
      throw new AppError(404, 'CARD_NOT_FOUND', 'Carta não encontrada.')
    }
    return fakeCard(id, lang)
  },
  async listSets() {
    return [
      {
        id: fakeSet.id,
        name: fakeSet.name,
        logoUrl: fakeSet.logoUrl,
        symbolUrl: null,
        cardCount: 12,
        officialCount: 10,
      },
      // A lista do TCGdex vem da coleção mais nova para a mais antiga.
      {
        id: 'base1',
        name: 'Base',
        logoUrl: null,
        symbolUrl: null,
        cardCount: 102,
        officialCount: 102,
      },
    ]
  },
  async findAll({ field, q }) {
    const all = field === 'illustrator' ? (q === 'Arita' ? aritaCards : []) : pikachuCards()
    return field === 'name'
      ? all.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))
      : all
  },
  async listIllustrators() {
    return ['Arita', 'Sugimori']
  },
  async getSet({ id }) {
    if (id !== fakeSet.id) throw new AppError(404, 'SET_NOT_FOUND', 'Coleção não encontrada.')
    return fakeSet
  },
  async ping() {
    if (!tcgdexUp) throw new Error('TCGdex fora do ar')
  },
}

// Google falso: o "code" decide o resultado e o perfil devolvido vem de `nextProfile`.
let nextProfile: GoogleProfile = { sub: 'google-a', email: 'a@example.com', name: 'Ana' }
const google: GoogleProvider = {
  createAuthorization: () => ({
    url: 'https://accounts.example/auth',
    state: 'test-state',
    codeVerifier: 'test-verifier',
  }),
  async exchange({ code }) {
    if (code === 'fail') throw new AppError(502, 'GOOGLE_TOKEN_ERROR', 'O Google recusou o login.')
    if (code === 'unverified') {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'E-mail não verificado.')
    }
    return nextProfile
  },
}

// Imagens falsas: "missing" no caminho = 404; "down" = erro 500.
const fetchImage = (async (input: string | URL | Request) => {
  const url = String(input)
  if (url.includes('missing')) return new Response('', { status: 404 })
  if (url.includes('down')) return new Response('', { status: 500 })
  return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } })
}) as typeof fetch

// Arquivo temporário (e não ":memory:"): o cliente libsql pode abrir uma conexão nova
// após transações, o que descartaria um banco em memória.
const dbFile = join(tmpdir(), `tcg-binder-test-${process.pid}.db`)
const db = createDb(`file:${dbFile}`)
let server: Server
let base: string

/** Cliente HTTP com "jar" de cookies próprio, simulando um navegador. Não segue redirecionamentos. */
class Client {
  private jar = new Map<string, string>()

  async fetch(path: string, init: { method?: string; body?: unknown } = {}) {
    const headers = new Headers()
    if (init.body !== undefined) headers.set('content-type', 'application/json')
    if (this.jar.size > 0) {
      headers.set('cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '))
    }

    const res = await fetch(`${base}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      redirect: 'manual',
    })

    for (const setCookie of res.headers.getSetCookie()) {
      const [pair = ''] = setCookie.split(';')
      const eq = pair.indexOf('=')
      const name = pair.slice(0, eq)
      const value = pair.slice(eq + 1)
      if (value === '') this.jar.delete(name)
      else this.jar.set(name, value)
    }
    return res
  }

  get = (path: string) => this.fetch(path)
  post = (path: string, body?: unknown) => this.fetch(path, { method: 'POST', body })
  patch = (path: string, body: unknown) => this.fetch(path, { method: 'PATCH', body })
  put = (path: string, body: unknown) => this.fetch(path, { method: 'PUT', body })
  delete = (path: string) => this.fetch(path, { method: 'DELETE' })

  hasCookie = (name: string) => this.jar.has(name)
}

async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T
}

type CollectionBody = {
  items: { cardId: string; quantity: number }[]
  totals: Record<string, number>
}
type MeBody = { user: { id: string; email: string; name: string | null } | null }

/** Faz o fluxo completo de login (início + retorno do Google) e devolve o cliente logado. */
async function loginAs(profile: GoogleProfile, returnTo?: string) {
  nextProfile = profile
  const client = new Client()
  const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''
  const start = await client.get(`/api/auth/google${query}`)
  expect(start.status).toBe(302)
  const callback = await client.get('/api/auth/google/callback?code=ok&state=test-state')
  expect(callback.status).toBe(302)
  return { client, location: callback.headers.get('location') }
}

/** POST cru, para controlar o cabeçalho Origin (o fetch do Node nem sempre deixa). */
function rawPost(path: string, headers: Record<string, string>) {
  return new Promise<number>((resolve, reject) => {
    const url = new URL(base)
    const req = http.request(
      { host: url.hostname, port: url.port, path, method: 'POST', headers },
      (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      },
    )
    req.on('error', reject)
    req.end()
  })
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: './drizzle' })
  server = createApp({ db, cards, google, appUrl: 'http://localhost', fetchImage }).listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
  // No Windows o arquivo fica travado (EPERM) enquanto o cliente libsql estiver aberto.
  db.$client.close()
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      rmSync(dbFile + suffix, { force: true })
    } catch {
      // Limpeza best-effort: é um arquivo temporário do sistema.
    }
  }
})

beforeEach(async () => {
  // Ordem importa: filhos antes dos pais.
  await db.delete(wishlistItems)
  await db.delete(binderSlots)
  await db.delete(binders)
  await db.delete(collectionItems)
  await db.delete(sessions)
  await db.delete(users)
})

describe('/api/health', () => {
  it('responde ok sem tocar em nada por padrão', async () => {
    const res = await new Client().get('/api/health')
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({ ok: true })
  })

  it('respostas da API trazem o tempo no Server-Timing', async () => {
    const res = await new Client().get('/api/health')
    expect(res.headers.get('server-timing')).toMatch(/^app;dur=\d+(\.\d)?$/)
  })

  it('deep=1 testa banco e TCGdex', async () => {
    const res = await new Client().get('/api/health?deep=1')
    expect(res.status).toBe(200)
    expect(await json(res)).toMatchObject({
      ok: true,
      checks: { database: { ok: true }, tcgdex: { ok: true } },
    })
  })

  it('deep=1 responde 503 quando o TCGdex está fora', async () => {
    tcgdexUp = false
    try {
      const res = await new Client().get('/api/health?deep=1')
      expect(res.status).toBe(503)
      expect(await json(res)).toMatchObject({
        ok: false,
        checks: { database: { ok: true }, tcgdex: { ok: false, error: 'TCGdex fora do ar' } },
      })
    } finally {
      tcgdexUp = true
    }
  })
})

describe('/api/cards/by-number', () => {
  const byNumber = (query: string) => new Client().get(`/api/cards/by-number?${query}`)

  it('acha a carta pelo número e pelo total oficial, com a coleção', async () => {
    const res = await byNumber('number=5&total=10')
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({
      items: [
        {
          id: 'sv09-005',
          localId: '005',
          name: 'Carta 005',
          imageUrl: null,
          set: { id: 'sv09', name: 'Amigos de Jornada', symbolUrl: null },
        },
      ],
    })
  })

  it('acha secretas (acima do total) e pela coleção, sem total', async () => {
    const secret = await json<{ items: { id: string }[] }>(await byNumber('number=011&total=10'))
    expect(secret.items.map((c) => c.id)).toEqual(['sv09-011'])
    const promo = await json<{ items: { id: string }[] }>(await byNumber('number=003&setId=sv09'))
    expect(promo.items.map((c) => c.id)).toEqual(['sv09-003'])
  })

  it('volta vazio quando nada bate ou a coleção não abre no TCGdex', async () => {
    expect(await json(await byNumber('number=099&total=10'))).toEqual({ items: [] })
    expect(await json(await byNumber('number=1&total=77'))).toEqual({ items: [] })
    // base1 está na lista, mas o provedor falso responde 404 para ela.
    expect(await json(await byNumber('number=4&total=102'))).toEqual({ items: [] })
  })

  it('recusa número inválido e pedido sem total nem coleção', async () => {
    expect((await byNumber('number=abc&total=10')).status).toBe(400)
    expect((await byNumber('number=5')).status).toBe(400)
  })
})

describe('/api/img', () => {
  const img = (src: string) => new Client().get(`/api/img?src=${encodeURIComponent(src)}`)

  it('repassa imagens do TCGdex com cache longo', async () => {
    const res = await img('https://assets.tcgdex.net/pt/sv/sv09/001/low.webp')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toContain('s-maxage=31536000')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('imagem que não existe: 404 cacheado por menos tempo', async () => {
    const res = await img('https://assets.tcgdex.net/en/sv/sv09/missing/low.webp')
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toContain('s-maxage=86400')
  })

  it('erro do TCGdex: 502 sem cache', async () => {
    const res = await img('https://assets.tcgdex.net/en/sv/down/001/low.webp')
    expect(res.status).toBe(502)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('não é um proxy aberto', async () => {
    for (const src of [
      'https://evil.example/x.webp',
      'http://assets.tcgdex.net/pt/sv/sv09/001/low.webp',
      'https://assets.tcgdex.net.evil.example/a/b.webp',
      'https://assets.tcgdex.net/pt/../../etc/passwd',
    ]) {
      expect((await img(src)).status).toBe(400)
    }
  })
})

describe('catálogo (público)', () => {
  it('busca cartas sem login', async () => {
    const res = await new Client().get('/api/cards?q=pikachu')
    expect(res.status).toBe(200)
    const body = await json<{ items: unknown[]; page: number }>(res)
    expect(body.items).toHaveLength(1)
    expect(body.page).toBe(1)
  })

  it('rejeita busca curta demais', async () => {
    expect((await new Client().get('/api/cards?q=p')).status).toBe(400)
  })

  it('rejeita idioma não habilitado', async () => {
    expect((await new Client().get('/api/cards?q=pikachu&lang=xx')).status).toBe(400)
  })

  it('erros do catálogo não vão para o cache', async () => {
    const res = await new Client().get('/api/cards/missing')
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('aceita inglês e devolve as variantes da carta', async () => {
    const res = await new Client().get('/api/cards/base1-25?lang=en')
    expect(res.status).toBe(200)
    expect(await json(res)).toMatchObject({ language: 'en', variants: ['normal', 'reverse'] })
  })
})

describe('login com Google', () => {
  it('sem login, /me responde 200 com user null', async () => {
    const res = await new Client().get('/api/auth/me')
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({ user: null })
  })

  it('o fluxo completo cria o usuário e a sessão', async () => {
    const { client, location } = await loginAs({
      sub: 'google-a',
      email: 'a@example.com',
      name: 'Ana',
      picture: 'https://img.example/a.png',
    })
    expect(location).toBe('/')
    expect(client.hasCookie('session')).toBe(true)

    const me = await json<MeBody>(await client.get('/api/auth/me'))
    expect(me.user).toMatchObject({ email: 'a@example.com', name: 'Ana' })
  })

  it('o início do fluxo redireciona ao Google e grava os cookies do fluxo', async () => {
    const client = new Client()
    const res = await client.get('/api/auth/google')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://accounts.example/auth')
    expect(client.hasCookie('oauth_state')).toBe(true)
    expect(client.hasCookie('oauth_verifier')).toBe(true)
  })

  it('logar de novo com a mesma conta Google reaproveita o usuário', async () => {
    const first = await loginAs({ sub: 'google-a', email: 'a@example.com', name: 'Ana' })
    const second = await loginAs({ sub: 'google-a', email: 'a@example.com', name: 'Ana Maria' })
    const a = await json<MeBody>(await first.client.get('/api/auth/me'))
    const b = await json<MeBody>(await second.client.get('/api/auth/me'))
    expect(b.user?.id).toBe(a.user?.id)
    expect(b.user?.name).toBe('Ana Maria')
    expect(await db.select().from(users)).toHaveLength(1)
  })

  it('state errado não cria sessão', async () => {
    const client = new Client()
    await client.get('/api/auth/google')
    const res = await client.get('/api/auth/google/callback?code=ok&state=OUTRO')
    expect(res.headers.get('location')).toBe('/login?error=state')
    expect(client.hasCookie('session')).toBe(false)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('callback sem ter iniciado o fluxo não cria sessão', async () => {
    const res = await new Client().get('/api/auth/google/callback?code=ok&state=test-state')
    expect(res.headers.get('location')).toBe('/login?error=state')
  })

  it('o estado do fluxo vale uma tentativa só', async () => {
    const client = new Client()
    await client.get('/api/auth/google')
    await client.get('/api/auth/google/callback?code=ok&state=test-state')
    const again = await client.get('/api/auth/google/callback?code=ok&state=test-state')
    expect(again.headers.get('location')).toBe('/login?error=state')
  })

  it('usuário que nega o acesso volta ao login com aviso', async () => {
    const client = new Client()
    await client.get('/api/auth/google')
    const res = await client.get('/api/auth/google/callback?error=access_denied&state=test-state')
    expect(res.headers.get('location')).toBe('/login?error=denied')
  })

  it('falha na troca do código com o Google volta ao login', async () => {
    const client = new Client()
    await client.get('/api/auth/google')
    const res = await client.get('/api/auth/google/callback?code=fail&state=test-state')
    expect(res.headers.get('location')).toBe('/login?error=google')
    expect(client.hasCookie('session')).toBe(false)
  })

  it('e-mail não verificado volta ao login com aviso próprio', async () => {
    const client = new Client()
    await client.get('/api/auth/google')
    const res = await client.get('/api/auth/google/callback?code=unverified&state=test-state')
    expect(res.headers.get('location')).toBe('/login?error=unverified')
  })

  it('volta para a página de origem após o login', async () => {
    const { location } = await loginAs(
      { sub: 'google-a', email: 'a@example.com' },
      '/cards/base1-25',
    )
    expect(location).toBe('/cards/base1-25')
  })

  it('ignora returnTo externo (open redirect)', async () => {
    const { location } = await loginAs(
      { sub: 'google-a', email: 'a@example.com' },
      'https://evil.example/x',
    )
    expect(location).toBe('/')
  })

  it('safeReturnTo só aceita caminhos internos', () => {
    expect(safeReturnTo('/collection')).toBe('/collection')
    expect(safeReturnTo('/cards/base1-25?lang=pt')).toBe('/cards/base1-25?lang=pt')
    expect(safeReturnTo('//evil.example')).toBe('/')
    expect(safeReturnTo('/\\evil.example')).toBe('/')
    expect(safeReturnTo('https://evil.example')).toBe('/')
    expect(safeReturnTo('/a b')).toBe('/')
    expect(safeReturnTo(undefined)).toBe('/')
  })

  it('logout encerra a sessão no servidor', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    expect((await client.post('/api/auth/logout')).status).toBe(204)
    expect(client.hasCookie('session')).toBe(false)
    expect(await json(await client.get('/api/auth/me'))).toEqual({ user: null })
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('sessão expirada é rejeitada e apagada', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    await db.update(sessions).set({ expiresAt: Date.now() - 1000 })

    expect(await json(await client.get('/api/auth/me'))).toEqual({ user: null })
    expect((await client.get('/api/collection')).status).toBe(401)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('sessão perto de vencer é renovada', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    const soon = Date.now() + 24 * 60 * 60 * 1000
    await db.update(sessions).set({ expiresAt: soon })

    await client.get('/api/auth/me')
    const [row] = await db.select().from(sessions)
    expect(row!.expiresAt).toBeGreaterThan(Date.now() + 25 * 24 * 60 * 60 * 1000)
  })

  it('o token da sessão não fica gravado no banco', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    const [row] = await db.select().from(sessions)
    // O cookie tem o token; o banco só o hash (64 hex), então os dois nunca coincidem.
    expect(row!.id).toMatch(/^[0-9a-f]{64}$/)
    expect(client.hasCookie('session')).toBe(true)
  })
})

describe('proteção contra CSRF (Origin)', () => {
  it('bloqueia escrita vinda de outra origem', async () => {
    const status = await rawPost('/api/auth/logout', { origin: 'https://evil.example' })
    expect(status).toBe(403)
  })

  it('aceita escrita da mesma origem', async () => {
    const url = new URL(base)
    const status = await rawPost('/api/auth/logout', { origin: `http://${url.host}` })
    expect(status).toBe(204)
  })

  it('aceita a origem do APP_URL mesmo com o Host reescrito (proxy do Vite em dev)', async () => {
    // O app de teste usa appUrl http://localhost, mas a requisição chega com Host 127.0.0.1:porta.
    const status = await rawPost('/api/auth/logout', { origin: 'http://localhost' })
    expect(status).toBe(204)
  })
})

describe('/api/collection', () => {
  type ItemBody = {
    id: number
    cardId: string
    language: string
    variant: string
    condition: string
    quantity: number
    binderCount: number
  }

  async function setup(sub = 'google-a') {
    const { client } = await loginAs({ sub, email: `${sub}@example.com` })
    const add = async (body: Record<string, unknown>) => {
      const res = await client.post('/api/collection', body)
      expect(res.status).toBe(201)
      return json<ItemBody>(res)
    }
    const list = async (lang = 'pt') =>
      json<CollectionBody>(await client.get(`/api/collection?lang=${lang}`))
    return { client, add, list }
  }

  it('exige login', async () => {
    const client = new Client()
    expect((await client.get('/api/collection')).status).toBe(401)
    expect((await client.post('/api/collection', { cardId: 'base1-25' })).status).toBe(401)
    expect((await client.patch('/api/collection/1', { quantity: 2 })).status).toBe(401)
    expect((await client.delete('/api/collection/1')).status).toBe(401)
  })

  it('começa vazia', async () => {
    const { list } = await setup()
    expect(await list()).toEqual({ items: [], totals: { uniqueCards: 0, totalCards: 0 } })
  })

  it('adiciona com quantidade 1, condição NM e a primeira variante da carta', async () => {
    const { add } = await setup()
    const item = await add({ cardId: 'base1-25' })
    expect(item).toMatchObject({
      cardId: 'base1-25',
      quantity: 1,
      language: 'pt',
      variant: 'normal',
      condition: 'NM',
      name: 'Pikachu',
    })
    expect(item).not.toHaveProperty('userId')

    // Carta que só existe em holo: o padrão é holo.
    expect((await add({ cardId: 'base1-4-holo' })).variant).toBe('holo')
  })

  it('adicionar a mesma cópia de novo soma a quantidade (upsert)', async () => {
    const { add, list } = await setup()
    await add({ cardId: 'base1-25', quantity: 2 })
    expect((await add({ cardId: 'base1-25', quantity: 3 })).quantity).toBe(5)
    const body = await list()
    expect(body.items).toHaveLength(1)
    expect(body.totals).toEqual({ uniqueCards: 1, totalCards: 5 })
  })

  it('variante ou condição diferente é outra cópia; uniqueCards conta cartas', async () => {
    const { add, list } = await setup()
    await add({ cardId: 'base1-25' })
    await add({ cardId: 'base1-25', variant: 'reverse' })
    await add({ cardId: 'base1-25', condition: 'LP', quantity: 2 })
    const body = await list()
    expect(body.items).toHaveLength(3)
    expect(body.totals).toEqual({ uniqueCards: 1, totalCards: 4 })
  })

  it('rejeita variante em que a carta não foi impressa e condição inválida', async () => {
    const { client } = await setup()
    const holo = await client.post('/api/collection', { cardId: 'base1-25', variant: 'holo' })
    expect(holo.status).toBe(400)
    expect(await json(holo)).toMatchObject({ error: { code: 'VARIANT_NOT_AVAILABLE' } })
    const bad = await client.post('/api/collection', { cardId: 'base1-25', condition: 'Mint' })
    expect(bad.status).toBe(400)
  })

  it('não adiciona carta inexistente no TCGdex', async () => {
    const { client } = await setup()
    expect((await client.post('/api/collection', { cardId: 'missing' })).status).toBe(404)
  })

  it('idiomas são coleções separadas', async () => {
    const { add, list } = await setup()
    await add({ cardId: 'base1-25', language: 'en', quantity: 2 })
    expect((await list('pt')).items).toHaveLength(0)
    expect((await list('en')).items[0]).toMatchObject({ language: 'en', quantity: 2 })
  })

  it('rejeita idioma não habilitado', async () => {
    const { client } = await setup()
    expect((await client.post('/api/collection', { cardId: 'x', language: 'xx' })).status).toBe(400)
  })

  it('define a quantidade exata', async () => {
    const { client, add } = await setup()
    const item = await add({ cardId: 'base1-25' })
    const res = await client.patch(`/api/collection/${item.id}`, { quantity: 7 })
    expect(res.status).toBe(200)
    expect((await json<ItemBody>(res)).quantity).toBe(7)
  })

  it('rejeita quantidade menor que 1, corpo vazio e id inválido', async () => {
    const { client, add } = await setup()
    const item = await add({ cardId: 'base1-25' })
    expect((await client.patch(`/api/collection/${item.id}`, { quantity: 0 })).status).toBe(400)
    expect((await client.patch(`/api/collection/${item.id}`, {})).status).toBe(400)
    expect((await client.patch('/api/collection/base1-25', { quantity: 2 })).status).toBe(400)
  })

  it('PATCH em cópia que não existe dá 404', async () => {
    const { client } = await setup()
    expect((await client.patch('/api/collection/999', { quantity: 2 })).status).toBe(404)
  })

  it('muda condição e variante de uma cópia', async () => {
    const { client, add } = await setup()
    const item = await add({ cardId: 'base1-25' })
    const res = await client.patch(`/api/collection/${item.id}`, {
      condition: 'MP',
      variant: 'reverse',
    })
    expect(res.status).toBe(200)
    expect(await json(res)).toMatchObject({ id: item.id, condition: 'MP', variant: 'reverse' })

    const holo = await client.patch(`/api/collection/${item.id}`, { variant: 'holo' })
    expect(holo.status).toBe(400)
  })

  it('mudar para uma cópia que já existe junta as duas e leva os bolsos junto', async () => {
    const { client, add, list } = await setup()
    const nm = await add({ cardId: 'base1-25', quantity: 2 })
    const lp = await add({ cardId: 'base1-25', condition: 'LP', quantity: 3 })
    const binder = await json<{ id: string }>(await client.post('/api/binders', { name: 'X' }))
    await client.put(`/api/binders/${binder.id}/slots/4`, { collectionItemId: lp.id })

    const res = await client.patch(`/api/collection/${lp.id}`, { condition: 'NM' })
    expect(res.status).toBe(200)
    expect(await json(res)).toMatchObject({ id: nm.id, quantity: 5, binderCount: 1 })

    const body = await list()
    expect(body.items).toHaveLength(1)
    const detail = await json<BinderDetail>(await client.get(`/api/binders/${binder.id}`))
    expect(detail.slots).toEqual([
      { position: 4, item: expect.objectContaining({ id: nm.id, condition: 'NM' }) },
    ])
  })

  it('remove da coleção', async () => {
    const { client, add, list } = await setup()
    const item = await add({ cardId: 'base1-25' })
    expect((await client.delete(`/api/collection/${item.id}`)).status).toBe(204)
    expect((await client.delete(`/api/collection/${item.id}`)).status).toBe(404)
    expect((await list()).items).toHaveLength(0)
  })

  it('cada usuário tem a sua coleção (isolamento)', async () => {
    const a = await setup('google-a')
    const b = await setup('google-b')
    const item = await a.add({ cardId: 'base1-25', quantity: 2 })

    // B não vê a carta de A, nem consegue alterá-la ou apagá-la.
    expect((await b.list()).items).toHaveLength(0)
    expect((await b.client.patch(`/api/collection/${item.id}`, { quantity: 9 })).status).toBe(404)
    expect(
      (await b.client.patch(`/api/collection/${item.id}`, { variant: 'reverse' })).status,
    ).toBe(404)
    expect((await b.client.delete(`/api/collection/${item.id}`)).status).toBe(404)

    // A segue com a carta intacta.
    const listA = await a.list()
    expect(listA.items).toHaveLength(1)
    expect(listA.items[0]?.quantity).toBe(2)
  })

  it('a mesma carta em duas coleções não se mistura', async () => {
    const a = await setup('google-a')
    const b = await setup('google-b')
    await a.add({ cardId: 'base1-25', quantity: 2 })
    await b.add({ cardId: 'base1-25', quantity: 5 })
    expect((await a.list()).items[0]?.quantity).toBe(2)
    expect((await b.list()).items[0]?.quantity).toBe(5)
  })
})

describe('/api/sets', () => {
  it('lista as coleções sem login', async () => {
    const res = await new Client().get('/api/sets')
    expect(res.status).toBe(200)
    const body = await json<{ items: { id: string }[] }>(res)
    expect(body.items.map((s) => s.id)).toEqual(['sv09', 'base1'])
  })

  it('detalha uma coleção com as cartas', async () => {
    const body = await json<SetDetail>(await new Client().get('/api/sets/sv09'))
    expect(body.cards).toHaveLength(12)
  })

  it('coleção inexistente dá 404', async () => {
    expect((await new Client().get('/api/sets/nada')).status).toBe(404)
  })
})

describe('/api/binders', () => {
  type ItemBody = { id: number; cardId: string; quantity: number; binderCount: number }
  type BinderList = { items: BinderSummary[] }

  async function setup(sub = 'google-a') {
    const { client } = await loginAs({ sub, email: `${sub}@example.com` })
    const add = async (cardId: string, quantity = 1) =>
      json<ItemBody>(await client.post('/api/collection', { cardId, quantity }))
    const create = async (body: Record<string, unknown>) => {
      const res = await client.post('/api/binders', body)
      expect(res.status).toBe(201)
      return json<BinderSummary>(res)
    }
    const detail = async (id: string) => json<BinderDetail>(await client.get(`/api/binders/${id}`))
    const put = (binderId: string, position: number | string, collectionItemId: number) =>
      client.put(`/api/binders/${binderId}/slots/${position}`, { collectionItemId })
    return { client, add, create, detail, put }
  }

  it('exige login', async () => {
    const client = new Client()
    expect((await client.get('/api/binders')).status).toBe(401)
    expect((await client.post('/api/binders', { name: 'X' })).status).toBe(401)
  })

  it('cria um binder em branco e coloca cartas em qualquer bolso', async () => {
    const { add, create, detail, put } = await setup()
    const pikachu = await add('base1-25')
    const binder = await create({ name: 'Pikachus' })
    expect(binder).toMatchObject({ name: 'Pikachus', set: null, filled: 0, templateSize: null })

    // Bolso na página 51: binder em branco não tem limite de páginas.
    expect((await put(binder.id, 450, pikachu.id)).status).toBe(204)
    const d = await detail(binder.id)
    expect(d.slots).toEqual([
      { position: 450, item: expect.objectContaining({ cardId: 'base1-25', binderCount: 1 }) },
    ])
  })

  it('a mesma carta pode estar em vários bolsos e binders; binderCount conta binders', async () => {
    const { client, add, create, put } = await setup()
    const pikachu = await add('base1-25')
    const a = await create({ name: 'A' })
    const b = await create({ name: 'B' })
    expect((await put(a.id, 0, pikachu.id)).status).toBe(204)
    expect((await put(a.id, 1, pikachu.id)).status).toBe(204)
    expect((await put(b.id, 0, pikachu.id)).status).toBe(204)

    const list = await json<CollectionBody>(await client.get('/api/collection'))
    expect(list.items[0]).toMatchObject({ quantity: 1, binderCount: 2 })

    const binders = await json<BinderList>(await client.get('/api/binders'))
    expect(Object.fromEntries(binders.items.map((x) => [x.name, x.filled]))).toEqual({ A: 2, B: 1 })
  })

  it('trocar a carta do bolso e esvaziar', async () => {
    const { client, add, create, detail, put } = await setup()
    const p1 = await add('base1-25')
    const p2 = await add('base1-58')
    const binder = await create({ name: 'Trocas' })
    await put(binder.id, 3, p1.id)
    await put(binder.id, 3, p2.id)
    expect((await detail(binder.id)).slots.map((s) => s.item.cardId)).toEqual(['base1-58'])

    expect((await client.delete(`/api/binders/${binder.id}/slots/3`)).status).toBe(204)
    expect((await client.delete(`/api/binders/${binder.id}/slots/3`)).status).toBe(404)
    expect((await detail(binder.id)).slots).toEqual([])
  })

  it('rejeita posição negativa, absurda ou não numérica', async () => {
    const { add, create, put } = await setup()
    const p = await add('base1-25')
    const binder = await create({ name: 'X' })
    for (const pos of ['-1', '90000', 'abc']) {
      expect((await put(binder.id, pos, p.id)).status).toBe(400)
    }
  })

  it('tirar a carta da coleção esvazia os bolsos dela', async () => {
    const { client, add, create, detail, put } = await setup()
    const p = await add('base1-25')
    const binder = await create({ name: 'X' })
    await put(binder.id, 0, p.id)
    await client.delete(`/api/collection/${p.id}`)
    expect((await detail(binder.id)).slots).toEqual([])
  })

  it('renomear e apagar (as cartas continuam na coleção)', async () => {
    const { client, add, create, put } = await setup()
    const p = await add('base1-25')
    const binder = await create({ name: 'Velho' })
    await put(binder.id, 0, p.id)

    expect((await client.patch(`/api/binders/${binder.id}`, { name: 'Novo' })).status).toBe(204)
    expect((await client.patch(`/api/binders/${binder.id}`, { name: '  ' })).status).toBe(400)
    const list = await json<BinderList>(await client.get('/api/binders'))
    expect(list.items[0]?.name).toBe('Novo')

    expect((await client.delete(`/api/binders/${binder.id}`)).status).toBe(204)
    expect((await client.get(`/api/binders/${binder.id}`)).status).toBe(404)
    const collection = await json<CollectionBody>(await client.get('/api/collection'))
    expect(collection.items).toHaveLength(1)
  })

  it('Core Set (padrão): uma de cada carta numerada, sem as secretas', async () => {
    const { create, detail } = await setup()
    const binder = await create({ name: 'Amigos de Jornada', setId: 'sv09' })
    expect(binder).toMatchObject({
      set: { id: 'sv09', name: 'Amigos de Jornada' },
      setType: 'core',
      filled: 0,
      templateSize: 10,
    })
    const d = await detail(binder.id)
    expect(d.template?.map((c) => c.id)).toEqual(fakeSet.cards.slice(0, 10).map((c) => c.id))
    expect(d.template?.every((c) => c.variant === undefined)).toBe(true)
  })

  it('Master Set: todas as cartas, um bolso por versão de booster', async () => {
    const { create, detail } = await setup()
    const binder = await create({ name: 'AJ master', setId: 'sv09', setType: 'master' })
    // 11 cartas normal+reverse (a holo carimbada da 005 fica de fora) + a 011, só holo.
    expect(binder).toMatchObject({ setType: 'master', templateSize: 23 })
    const d = await detail(binder.id)
    expect(d.template?.slice(0, 2)).toMatchObject([
      { id: 'sv09-001', variant: 'normal' },
      { id: 'sv09-001', variant: 'reverse' },
    ])
    expect(d.template?.filter((c) => c.id === 'sv09-005').map((c) => c.variant)).toEqual([
      'normal',
      'reverse',
    ])
    expect(d.template?.filter((c) => c.id === 'sv09-011').map((c) => c.variant)).toEqual(['holo'])
  })

  it('Master Set: cada bolso só aceita a sua versão; preencher e o atalho respeitam isso', async () => {
    const { client, add, create, detail, put } = await setup()
    await add('sv09-001') // normal
    const reverse = await json<ItemBody>(
      await client.post('/api/collection', { cardId: 'sv09-001', variant: 'reverse' }),
    )
    const binder = await create({ name: 'AJ', setId: 'sv09', setType: 'master', fill: true })
    expect(binder.filled).toBe(2)
    expect((await detail(binder.id)).slots.map((s) => [s.position, s.item.variant])).toEqual([
      [0, 'normal'],
      [1, 'reverse'],
    ])

    const wrong = await put(binder.id, 0, reverse.id)
    expect(wrong.status).toBe(400)
    expect(await json(wrong)).toMatchObject({ error: { code: 'WRONG_VARIANT_FOR_POCKET' } })

    // Atalho no bolso 3 (sv09-002 reverse): a variante vem do bolso, não do pedido.
    const added = await client.post(`/api/binders/${binder.id}/slots/3/add`, {
      variant: 'normal',
    })
    expect(await json(added)).toMatchObject({ cardId: 'sv09-002', variant: 'reverse' })
  })

  it('Grand Master Set: o Master mais as impressões especiais', async () => {
    const { create, detail } = await setup()
    const binder = await create({ name: 'AJ GM', setId: 'sv09', setType: 'grandmaster' })
    expect(binder).toMatchObject({ setType: 'grandmaster', templateSize: 24 })
    const d = await detail(binder.id)
    expect(d.template?.filter((c) => c.id === 'sv09-005').map((c) => c.variant)).toEqual([
      'normal',
      'reverse',
      'holo:cosmos@player-rewards-program',
    ])
  })

  it('cópia com impressão especial: aceita se existir e entra no bolso certo', async () => {
    const { client, create, put } = await setup()
    const special = await client.post('/api/collection', {
      cardId: 'sv09-005',
      variant: 'holo:cosmos@player-rewards-program',
    })
    expect(special.status).toBe(201)
    const item = await json<ItemBody>(special)
    const invalid = await client.post('/api/collection', {
      cardId: 'sv09-005',
      variant: 'holo:qualquer-coisa',
    })
    expect(invalid.status).toBe(400)
    const malformed = await client.post('/api/collection', {
      cardId: 'sv09-005',
      variant: 'nao-e-variante',
    })
    expect(malformed.status).toBe(400)

    const binder = await create({ name: 'GM', setId: 'sv09', setType: 'grandmaster' })
    const d = await json<BinderDetail>(await client.get(`/api/binders/${binder.id}`))
    const pocket = d.template!.findIndex(
      (c) => c.id === 'sv09-005' && c.variant === 'holo:cosmos@player-rewards-program',
    )
    expect((await put(binder.id, pocket, item.id)).status).toBe(204)
    expect((await put(binder.id, pocket - 1, item.id)).status).toBe(400)
  })

  it('rejeita tipo de binder desconhecido', async () => {
    const { client } = await setup()
    const res = await client.post('/api/binders', { name: 'X', setId: 'sv09', setType: 'grand' })
    expect(res.status).toBe(400)
  })

  it('coleção inexistente não cria binder', async () => {
    const { client } = await setup()
    expect((await client.post('/api/binders', { name: 'X', setId: 'nada' })).status).toBe(404)
    const list = await json<BinderList>(await client.get('/api/binders'))
    expect(list.items).toEqual([])
  })

  it('fill: true já coloca as cartas que o usuário tem no bolso certo', async () => {
    const { add, create, detail } = await setup()
    await add('sv09-003')
    await add('sv09-010', 2)
    await add('base1-25') // fora da coleção: ignorada
    const binder = await create({ name: 'AJ', setId: 'sv09', fill: true })
    expect(binder.filled).toBe(2)
    const d = await detail(binder.id)
    expect(d.slots.map((s) => [s.position, s.item.cardId, s.item.quantity])).toEqual([
      [2, 'sv09-003', 1],
      [9, 'sv09-010', 2],
    ])
  })

  it('com várias cópias da carta, o preenchimento escolhe normal na melhor condição', async () => {
    const { add, create, detail } = await setup()
    await add('sv09-003') // normal NM
    const { client } = await loginAs({ sub: 'google-a', email: 'google-a@example.com' })
    await client.post('/api/collection', { cardId: 'sv09-001', variant: 'reverse' })
    await client.post('/api/collection', { cardId: 'sv09-001', condition: 'LP' })
    await client.post('/api/collection', { cardId: 'sv09-001' })
    const binder = await create({ name: 'AJ', setId: 'sv09', fill: true })
    const d = await detail(binder.id)
    expect(d.slots.map((s) => [s.position, s.item.variant, s.item.condition])).toEqual([
      [0, 'normal', 'NM'],
      [2, 'normal', 'NM'],
    ])
  })

  it('preencher depois só ocupa bolsos vazios e é idempotente', async () => {
    const { client, add, create } = await setup()
    const binder = await create({ name: 'AJ', setId: 'sv09' })
    await add('sv09-001')
    await add('sv09-005')
    const fill = async () =>
      json<{ placed: number }>(await client.post(`/api/binders/${binder.id}/fill`))
    expect(await fill()).toEqual({ placed: 2 })
    expect(await fill()).toEqual({ placed: 0 })
  })

  it('atalho: a carta que falta entra na coleção e já vai para o bolso', async () => {
    const { client, create, detail } = await setup()
    const binder = await create({ name: 'AJ', setId: 'sv09' })

    const res = await client.post(`/api/binders/${binder.id}/slots/2/add`)
    expect(res.status).toBe(201)
    expect(await json(res)).toMatchObject({
      cardId: 'sv09-003',
      variant: 'normal',
      condition: 'NM',
      quantity: 1,
      binderCount: 1,
    })
    expect((await detail(binder.id)).slots.map((s) => [s.position, s.item.cardId])).toEqual([
      [2, 'sv09-003'],
    ])

    // Com variante e condição escolhidas, outra cópia vai para o bolso no lugar.
    const reverse = await client.post(`/api/binders/${binder.id}/slots/2/add`, {
      variant: 'reverse',
      condition: 'LP',
    })
    expect(await json(reverse)).toMatchObject({ variant: 'reverse', condition: 'LP' })
    const collection = await json<CollectionBody>(await client.get('/api/collection'))
    expect(collection.items).toHaveLength(2)
  })

  it('atalho: só em binder de coleção, dentro do molde e com variante válida', async () => {
    const { client, create } = await setup()
    const livre = await create({ name: 'Livre' })
    const aj = await create({ name: 'AJ', setId: 'sv09' })
    const add = (id: string, pos: number, body?: unknown) =>
      client.post(`/api/binders/${id}/slots/${pos}/add`, body)

    expect((await add(livre.id, 0)).status).toBe(400)
    expect((await add(aj.id, 12)).status).toBe(400)
    expect((await add(aj.id, 0, { variant: 'holo' })).status).toBe(400)
    const collection = await json<CollectionBody>(await client.get('/api/collection'))
    expect(collection.items).toEqual([])

    const other = await setup('google-b')
    expect((await other.client.post(`/api/binders/${aj.id}/slots/0/add`)).status).toBe(404)
  })

  it('preencher binder em branco dá 400', async () => {
    const { client, create } = await setup()
    const binder = await create({ name: 'Livre' })
    expect((await client.post(`/api/binders/${binder.id}/fill`)).status).toBe(400)
  })

  it('em binder de coleção, cada bolso só aceita a sua carta', async () => {
    const { add, create, put } = await setup()
    const c3 = await add('sv09-003')
    const binder = await create({ name: 'AJ', setId: 'sv09' })

    expect((await put(binder.id, 2, c3.id)).status).toBe(204)
    const wrong = await put(binder.id, 0, c3.id)
    expect(wrong.status).toBe(400)
    expect(await json(wrong)).toMatchObject({ error: { code: 'WRONG_CARD_FOR_POCKET' } })
    expect((await put(binder.id, 12, c3.id)).status).toBe(400) // depois da última carta
  })

  it('isolamento: ninguém vê nem mexe no binder de outro', async () => {
    const a = await setup('google-a')
    const binder = await a.create({ name: 'Meu' })

    const b = await setup('google-b')
    const theirs = await b.add('base1-25')

    expect((await b.client.get(`/api/binders/${binder.id}`)).status).toBe(404)
    expect((await b.client.patch(`/api/binders/${binder.id}`, { name: 'Hack' })).status).toBe(404)
    expect((await b.client.delete(`/api/binders/${binder.id}`)).status).toBe(404)
    expect((await b.put(binder.id, 0, theirs.id)).status).toBe(404)
    expect((await json<BinderList>(await b.client.get('/api/binders'))).items).toEqual([])

    // E o dono não consegue colocar a carta de outra pessoa no próprio binder.
    expect((await a.put(binder.id, 0, theirs.id)).status).toBe(404)
  })
})

describe('idiomas misturados (Sprint 6)', () => {
  type ItemBody = {
    id: number
    cardId: string
    language: string
    category: string | null
    types: string[] | null
  }

  async function setup(sub = 'google-a') {
    const { client } = await loginAs({ sub, email: `${sub}@example.com` })
    const add = async (body: Record<string, unknown>) =>
      json<ItemBody>(await client.post('/api/collection', body))
    return { client, add }
  }

  it('sem lang, a coleção traz todos os idiomas; com lang, só aquele', async () => {
    const { client, add } = await setup()
    await add({ cardId: 'base1-25', language: 'pt' })
    await add({ cardId: 'base1-25', language: 'en' })
    await add({ cardId: 'base1-58', language: 'es' })
    const all = await json<CollectionBody>(await client.get('/api/collection'))
    expect(all.items).toHaveLength(3)
    expect(all.totals).toEqual({ uniqueCards: 2, totalCards: 3 })
    const en = await json<CollectionBody>(await client.get('/api/collection?lang=en'))
    expect(en.items).toHaveLength(1)
  })

  it('a cópia guarda categoria e tipos da carta, em português em qualquer idioma', async () => {
    const { add } = await setup()
    expect(await add({ cardId: 'base1-25' })).toMatchObject({
      category: 'Pokémon',
      types: ['Elétrico'],
    })
    expect(await add({ cardId: 'base1-25', language: 'en' })).toMatchObject({
      category: 'Pokémon',
      types: ['Elétrico'],
    })
  })

  it('completa categoria e tipos das cópias antigas, só do próprio usuário', async () => {
    const a = await setup('google-a')
    const b = await setup('google-b')
    const old = await a.add({ cardId: 'base1-25' })
    const missing = await a.add({ cardId: 'base1-99' })
    const other = await b.add({ cardId: 'base1-25' })
    // Simula cópias de antes da Sprint 6 (sem tipos); "base1-99" some do TCGdex depois.
    await db.update(collectionItems).set({ category: null, types: null })
    gone.add('base1-99')
    try {
      // As duas saem da fila: uma com os tipos, a outra marcada como "sem tipos".
      const res = await a.client.post('/api/collection/complete')
      expect(await json(res)).toEqual({ updated: 2, more: false })
    } finally {
      gone.delete('base1-99')
    }
    const list = await json<{ items: ItemBody[] }>(await a.client.get('/api/collection'))
    const byId = Object.fromEntries(list.items.map((i) => [i.id, i]))
    expect(byId[old.id]).toMatchObject({ category: 'Pokémon', types: ['Elétrico'] })
    expect(byId[missing.id]).toMatchObject({ types: [] })
    const listB = await json<{ items: ItemBody[] }>(await b.client.get('/api/collection'))
    expect(listB.items.find((i) => i.id === other.id)?.types).toBeNull()
  })

  it('completar conta como progresso a carta que sumiu do TCGdex', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    await client.post('/api/collection', { cardId: 'base1-25' })
    await db.update(collectionItems).set({ types: null })
    gone.add('base1-25')
    try {
      // `updated: 0` faria o app achar que nada mudou e continuar com a cópia incompleta.
      const res = await client.post('/api/collection/complete')
      expect(await json(res)).toEqual({ updated: 1, more: false })
    } finally {
      gone.delete('base1-25')
    }
  })

  it('binder de coleção aceita a mesma carta em outro idioma', async () => {
    const { client, add } = await setup()
    const en = await add({ cardId: 'sv09-003', language: 'en' })
    const binder = await json<BinderSummary>(
      await client.post('/api/binders', { name: 'AJ', setId: 'sv09', language: 'pt' }),
    )
    const res = await client.put(`/api/binders/${binder.id}/slots/2`, { collectionItemId: en.id })
    expect(res.status).toBe(204)
  })

  it('preencher prefere a cópia no idioma do binder e usa outro idioma se não houver', async () => {
    const { client, add } = await setup()
    await add({ cardId: 'sv09-001', language: 'en' })
    await add({ cardId: 'sv09-001', language: 'pt', condition: 'LP' })
    await add({ cardId: 'sv09-002', language: 'en' })
    const binder = await json<BinderSummary>(
      await client.post('/api/binders', { name: 'AJ', setId: 'sv09', language: 'pt', fill: true }),
    )
    const d = await json<BinderDetail>(await client.get(`/api/binders/${binder.id}`))
    expect(d.slots.map((s) => [s.position, s.item.language])).toEqual([
      [0, 'pt'],
      [1, 'en'],
    ])
  })

  it('atalho do bolso pode adicionar em outro idioma', async () => {
    const { client } = await setup()
    const binder = await json<BinderSummary>(
      await client.post('/api/binders', { name: 'AJ', setId: 'sv09', language: 'pt' }),
    )
    const res = await client.post(`/api/binders/${binder.id}/slots/0/add`, { language: 'it' })
    expect(await json(res)).toMatchObject({ cardId: 'sv09-001', language: 'it' })
  })

  it('sem lang, a lista de binders traz todos os idiomas', async () => {
    const { client } = await setup()
    await client.post('/api/binders', { name: 'PT', language: 'pt' })
    await client.post('/api/binders', { name: 'FR', language: 'fr' })
    const all = await json<{ items: BinderSummary[] }>(await client.get('/api/binders'))
    expect(all.items.map((b) => b.name).sort()).toEqual(['FR', 'PT'])
    const fr = await json<{ items: BinderSummary[] }>(await client.get('/api/binders?lang=fr'))
    expect(fr.items.map((b) => b.name)).toEqual(['FR'])
  })
})

describe('binders por Pokémon ou artista (Sprint 7)', () => {
  type Candidate = { id: string; name: string; exact: boolean }
  const candidates = async (query: string) =>
    (await json<{ items: Candidate[] }>(await new Client().get(`/api/search/candidates?${query}`)))
      .items

  async function setup() {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    const create = async (body: Record<string, unknown>) => {
      const res = await client.post('/api/binders', body)
      expect(res.status).toBe(201)
      return json<BinderSummary>(res)
    }
    const detail = async (id: string) => json<BinderDetail>(await client.get(`/api/binders/${id}`))
    return { client, create, detail }
  }

  it('candidatas por nome: todas as variações, marcando as de nome exato, na ordem escolhida', async () => {
    const oldest = await candidates('field=name&query=Pikachu&sort=oldest')
    expect(oldest.map((c) => [c.id, c.exact])).toEqual([
      ['base1-25', false],
      ['base1-58', true],
      ['sv09-025', true],
      ['sv09-030', false],
    ])
    const newest = await candidates('field=name&query=Pikachu&sort=newest')
    expect(newest.map((c) => c.id)).toEqual(['sv09-025', 'sv09-030', 'base1-25', 'base1-58'])
    const byName = await candidates('field=name&query=Pikachu&sort=name')
    expect(byName.map((c) => c.name)[0]).toBe('Pikachu')
  })

  it('candidatas por artista e lista de artistas', async () => {
    const arita = await candidates('field=illustrator&query=Arita&sort=oldest')
    expect(arita.map((c) => c.id)).toEqual(['base1-4', 'sv09-001'])
    const res = await new Client().get('/api/search/illustrators')
    expect(await json(res)).toEqual({ items: ['Arita', 'Sugimori'] })
  })

  it('cria binder só com as cartas marcadas; as outras ficam como removidas', async () => {
    const { create, detail } = await setup()
    const binder = await create({
      name: 'Pikachus',
      search: {
        field: 'name',
        query: 'Pikachu',
        sort: 'oldest',
        cardIds: ['sv09-025', 'base1-58'],
      },
    })
    expect(binder).toMatchObject({
      search: { field: 'name', query: 'Pikachu', sort: 'oldest' },
      templateSize: 2,
      set: null,
    })
    expect((await detail(binder.id)).template?.map((c) => c.id)).toEqual(['base1-58', 'sv09-025'])
  })

  it('aceita uma busca com muitas cartas (até 2000 ids)', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    const cardIds = ['base1-58', ...Array.from({ length: 1999 }, (_, i) => `sv03.5-${i}`)]
    const res = await client.post('/api/binders', {
      name: 'Pikachus',
      search: { field: 'name', query: 'Pikachu', sort: 'oldest', cardIds },
    })
    expect(res.status).toBe(201)
    expect(await json(res)).toMatchObject({ templateSize: 1 })
  })

  it('corpo grande demais dá 413, não erro interno', async () => {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    const res = await client.post('/api/collection', { cardId: 'x'.repeat(20_000) })
    expect(res.status).toBe(413)
    expect(await json(res)).toMatchObject({ error: { code: 'BODY_TOO_LARGE' } })
  })

  it('rejeita seleção vazia de cartas e setId junto com busca', async () => {
    const { client } = await setup()
    const empty = await client.post('/api/binders', {
      name: 'X',
      search: { field: 'name', query: 'Pikachu', sort: 'oldest', cardIds: ['nao-existe'] },
    })
    expect(empty.status).toBe(400)
    const both = await client.post('/api/binders', {
      name: 'X',
      setId: 'sv09',
      search: { field: 'name', query: 'Pikachu', sort: 'oldest', cardIds: ['sv09-025'] },
    })
    expect(both.status).toBe(400)
  })

  it('cartas novas: só as lançadas depois (as removidas não voltam) e entram no fim', async () => {
    const { client, create, detail } = await setup()
    const binder = await create({
      name: 'Pikachus',
      search: { field: 'name', query: 'Pikachu', sort: 'oldest', cardIds: ['sv09-025'] },
    })
    const outside = async () =>
      json<{ items: Candidate[]; removed: Candidate[] }>(
        await client.get(`/api/binders/${binder.id}/new-cards`),
      )
    const fresh = async () => (await outside()).items
    expect(await fresh()).toEqual([])
    // As desmarcadas na criação aparecem à parte, para poder trazer de volta.
    expect((await outside()).removed.map((c) => c.id)).toEqual(['base1-25', 'base1-58', 'sv09-030'])

    newPikachu = true
    try {
      expect((await fresh()).map((c) => c.id)).toEqual(['sv09-099'])
      // Dá para trazer de volta uma removida também.
      const res = await client.post(`/api/binders/${binder.id}/cards`, {
        cardIds: ['sv09-099', 'base1-58', 'nao-existe'],
      })
      expect(await json(res)).toEqual({ added: 2 })
    } finally {
      newPikachu = false
    }
    expect((await detail(binder.id)).template?.map((c) => c.id)).toEqual([
      'sv09-025',
      'base1-58',
      'sv09-099',
    ])
  })

  it('remover bolso de binder de coleção puxa os seguintes, com as cartas colocadas', async () => {
    const { client, create, detail } = await setup()
    for (const id of ['sv09-001', 'sv09-002', 'sv09-003']) {
      await client.post('/api/collection', { cardId: id })
    }
    const binder = await create({ name: 'AJ', setId: 'sv09', fill: true })
    expect((await detail(binder.id)).slots.map((s) => s.position)).toEqual([0, 1, 2])

    const res = await client.delete(`/api/binders/${binder.id}/template/1`)
    expect(res.status).toBe(200)
    const d = await detail(binder.id)
    expect(d.templateSize).toBe(9)
    expect(d.template?.slice(0, 2).map((c) => c.id)).toEqual(['sv09-001', 'sv09-003'])
    expect(d.slots.map((s) => [s.position, s.item.cardId])).toEqual([
      [0, 'sv09-001'],
      [1, 'sv09-003'],
    ])
    expect((await client.delete(`/api/binders/${binder.id}/template/50`)).status).toBe(400)
  })

  it('binder em branco não tem bolsos reservados para remover', async () => {
    const { client, create } = await setup()
    const binder = await create({ name: 'Livre' })
    expect((await client.delete(`/api/binders/${binder.id}/template/0`)).status).toBe(400)
    expect((await client.get(`/api/binders/${binder.id}/new-cards`)).status).toBe(400)
  })

  it('a cópia guarda o artista', async () => {
    const { client } = await setup()
    const res = await client.post('/api/collection', { cardId: 'base1-25' })
    expect(await json(res)).toMatchObject({ illustrator: 'Alguém' })
  })
})

describe('organização do binder livre e personalização (Sprint 8)', () => {
  async function setup() {
    const { client } = await loginAs({ sub: 'google-a', email: 'a@example.com' })
    const add = async (cardId: string) =>
      json<{ id: number }>(await client.post('/api/collection', { cardId }))
    const binder = await json<BinderSummary>(await client.post('/api/binders', { name: 'Livre' }))
    const put = (position: number, id: number) =>
      client.put(`/api/binders/${binder.id}/slots/${position}`, { collectionItemId: id })
    const slots = async () =>
      (await json<BinderDetail>(await client.get(`/api/binders/${binder.id}`))).slots.map((s) => [
        s.position,
        s.item.cardId,
      ])
    return { client, add, binder, put, slots }
  }

  it('mover para bolso vazio e trocar com bolso ocupado', async () => {
    const { client, add, binder, put, slots } = await setup()
    const a = await add('base1-25')
    const b = await add('base1-58')
    await put(0, a.id)
    await put(1, b.id)
    const move = (from: number, to: number) =>
      client.post(`/api/binders/${binder.id}/move`, { from, to })

    expect((await move(0, 20)).status).toBe(204)
    expect(await slots()).toEqual([
      [1, 'base1-58'],
      [20, 'base1-25'],
    ])
    expect((await move(1, 20)).status).toBe(204)
    expect(await slots()).toEqual([
      [1, 'base1-25'],
      [20, 'base1-58'],
    ])
    expect((await move(5, 6)).status).toBe(404)
  })

  it('inserir página em branco empurra as cartas; remover página tira as cartas dela', async () => {
    const { client, add, binder, put, slots } = await setup()
    const a = await add('base1-25')
    const b = await add('base1-58')
    const c = await add('base1-4-holo')
    await put(2, a.id) // página 1
    await put(10, b.id) // página 2
    await put(19, c.id) // página 3
    const page = (p: number, action: string) =>
      client.post(`/api/binders/${binder.id}/pages`, { page: p, action })

    expect((await page(1, 'insert')).status).toBe(204)
    expect(await slots()).toEqual([
      [2, 'base1-25'],
      [19, 'base1-58'],
      [28, 'base1-4-holo'],
    ])
    expect((await page(2, 'remove')).status).toBe(204)
    expect(await slots()).toEqual([
      [2, 'base1-25'],
      [19, 'base1-4-holo'],
    ])
  })

  it('organizar: reordena sem buracos pelo critério', async () => {
    const { client, add, binder, put, slots } = await setup()
    // Nomes do provedor falso: todas "Pikachu"; o número decide (fakeCard usa localId 25).
    const a = await add('base1-58')
    const b = await add('base1-25')
    await put(7, a.id)
    await put(30, b.id)
    const res = await client.post(`/api/binders/${binder.id}/organize`, { by: 'recent' })
    expect(await json(res)).toEqual({ organized: 2 })
    expect((await slots()).map((s) => s[0])).toEqual([0, 1])
    expect((await client.post(`/api/binders/${binder.id}/organize`, { by: 'x' })).status).toBe(400)
  })

  it('mover, páginas e organizar só valem para binder livre', async () => {
    const { client } = await setup()
    const aj = await json<BinderSummary>(
      await client.post('/api/binders', { name: 'AJ', setId: 'sv09' }),
    )
    const base = `/api/binders/${aj.id}`
    expect((await client.post(`${base}/move`, { from: 0, to: 1 })).status).toBe(400)
    expect((await client.post(`${base}/pages`, { page: 0, action: 'insert' })).status).toBe(400)
    expect((await client.post(`${base}/organize`, { by: 'name' })).status).toBe(400)
  })

  it('cor e capa: personaliza e volta ao padrão; só imagens do TCGdex', async () => {
    const { client, binder } = await setup()
    const patch = (body: unknown) => client.patch(`/api/binders/${binder.id}`, body)
    const cover = 'https://assets.tcgdex.net/pt/sv/sv09/001/high.webp'
    expect((await patch({ color: 'blue', coverImageUrl: cover })).status).toBe(204)
    let list = await json<{ items: BinderSummary[] }>(await client.get('/api/binders'))
    expect(list.items[0]).toMatchObject({ color: 'blue', coverImageUrl: cover, name: 'Livre' })

    expect((await patch({ color: null, coverImageUrl: null })).status).toBe(204)
    list = await json<{ items: BinderSummary[] }>(await client.get('/api/binders'))
    expect(list.items[0]).toMatchObject({ color: null, coverImageUrl: null })

    expect((await patch({ color: 'dourado' })).status).toBe(400)
    expect((await patch({ coverImageUrl: 'https://evil.example/x.webp' })).status).toBe(400)
  })
})

describe('lista de desejos (Sprint 8)', () => {
  type Wish = { id: number; cardId: string; language: string | null; variant: string | null }

  async function setup(sub = 'google-a') {
    const { client } = await loginAs({ sub, email: `${sub}@example.com` })
    const wish = async (body: Record<string, unknown>) => client.post('/api/wishlist', body)
    const list = async () =>
      (await json<{ items: Wish[] }>(await client.get('/api/wishlist'))).items
    return { client, wish, list }
  }

  it('exige login', async () => {
    expect((await new Client().get('/api/wishlist')).status).toBe(401)
  })

  it('adiciona desejo geral ou específico; repetido não duplica', async () => {
    const { wish, list } = await setup()
    expect((await wish({ cardId: 'base1-25' })).status).toBe(201)
    await wish({ cardId: 'base1-25' })
    await wish({ cardId: 'base1-25', language: 'en', variant: 'reverse' })
    expect((await list()).map((w) => [w.cardId, w.language, w.variant]).sort()).toEqual([
      ['base1-25', null, null],
      ['base1-25', 'en', 'reverse'],
    ])
    expect((await wish({ cardId: 'base1-25', variant: 'holo' })).status).toBe(400)
    expect((await wish({ cardId: 'missing' })).status).toBe(404)
  })

  it('cópia nova risca da lista só o que ela atende', async () => {
    const { client, wish, list } = await setup()
    await wish({ cardId: 'base1-25', language: 'en', variant: 'reverse' })
    await wish({ cardId: 'base1-25', language: 'pt' })
    await wish({ cardId: 'base1-58' })

    // Português normal: atende o desejo "pt, qualquer versão", não o "en reverse".
    const res = await client.post('/api/collection', { cardId: 'base1-25' })
    expect(await json(res)).toMatchObject({ wishlistRemoved: 1 })
    expect((await list()).map((w) => [w.cardId, w.language]).sort()).toEqual([
      ['base1-25', 'en'],
      ['base1-58', null],
    ])

    const enReverse = await client.post('/api/collection', {
      cardId: 'base1-25',
      language: 'en',
      variant: 'reverse',
    })
    expect(await json(enReverse)).toMatchObject({ wishlistRemoved: 1 })
    expect((await list()).map((w) => w.cardId)).toEqual(['base1-58'])
  })

  it('o atalho do bolso também risca da lista', async () => {
    const { client, wish, list } = await setup()
    await wish({ cardId: 'sv09-001' })
    const binder = await json<BinderSummary>(
      await client.post('/api/binders', { name: 'AJ', setId: 'sv09' }),
    )
    const res = await client.post(`/api/binders/${binder.id}/slots/0/add`)
    expect(await json(res)).toMatchObject({ cardId: 'sv09-001', wishlistRemoved: 1 })
    expect(await list()).toEqual([])
  })

  it('remover e isolamento entre usuários', async () => {
    const a = await setup('google-a')
    const b = await setup('google-b')
    const w = await json<Wish>(await a.wish({ cardId: 'base1-25' }))
    expect((await b.client.delete(`/api/wishlist/${w.id}`)).status).toBe(404)
    expect(await b.list()).toEqual([])
    expect((await a.client.delete(`/api/wishlist/${w.id}`)).status).toBe(204)
    expect(await a.list()).toEqual([])
  })
})

describe('importar coleção (Sprint 9)', () => {
  type ImportBody = {
    imported: number
    failed: { index: number; message: string }[]
    wishlistRemoved: number
  }
  async function setup(sub = 'google-a') {
    const { client } = await loginAs({ sub, email: `${sub}@example.com` })
    const run = async (mode: string, items: Record<string, unknown>[]) => {
      const res = await client.post('/api/collection/import', { mode, items })
      expect(res.status).toBe(200)
      return json<ImportBody>(res)
    }
    const list = async () => (await json<CollectionBody>(await client.get('/api/collection'))).items
    return { client, run, list }
  }

  it('exige login e limita o tamanho do lote', async () => {
    const body = { mode: 'set', items: [{ cardId: 'base1-25' }] }
    expect((await new Client().post('/api/collection/import', body)).status).toBe(401)
    const { client } = await setup()
    const items = Array.from({ length: 26 }, (_, i) => ({ cardId: `base1-${i}` }))
    expect((await client.post('/api/collection/import', { mode: 'set', items })).status).toBe(400)
  })

  it('importa as cartas boas e aponta as que falharam', async () => {
    const { run, list } = await setup()
    const result = await run('set', [
      { cardId: 'base1-25', quantity: 3 },
      { cardId: 'missing' },
      { cardId: 'base1-4-holo', variant: 'reverse' },
    ])
    expect(result.imported).toBe(1)
    expect(result.failed.map((f) => f.index)).toEqual([1, 2])
    expect(await list()).toMatchObject([
      { cardId: 'base1-25', variant: 'normal', quantity: 3, name: 'Pikachu' },
    ])
  })

  it('set repete sem duplicar; add soma; itens da mesma cópia se juntam', async () => {
    const { run, list } = await setup()
    const items = [
      { cardId: 'base1-25', quantity: 2 },
      { cardId: 'base1-25', variant: 'normal', quantity: 1 },
    ]
    await run('set', items)
    await run('set', items)
    expect(await list()).toMatchObject([{ quantity: 3 }])
    await run('add', items)
    expect(await list()).toMatchObject([{ quantity: 6 }])
    await run('add', [{ cardId: 'base1-25', quantity: 9999 }])
    expect(await list()).toMatchObject([{ quantity: 9999 }])
  })

  it('cópia que já existe não depende do TCGdex', async () => {
    const { run, list } = await setup()
    await run('set', [{ cardId: 'base1-25', variant: 'normal' }])
    gone.add('base1-25')
    try {
      const again = await run('set', [{ cardId: 'base1-25', variant: 'normal', quantity: 5 }])
      expect(again).toMatchObject({ imported: 1, failed: [] })
    } finally {
      gone.delete('base1-25')
    }
    expect(await list()).toMatchObject([{ quantity: 5 }])
  })

  it('cópia nova risca o desejo; acertar a quantidade de uma antiga não', async () => {
    const { client, run } = await setup()
    await run('set', [{ cardId: 'base1-25', variant: 'normal' }])
    await client.post('/api/wishlist', { cardId: 'base1-25' })
    await client.post('/api/wishlist', { cardId: 'base1-58' })
    const items = ['base1-25', 'base1-58'].map((cardId) => ({ cardId, variant: 'normal' }))
    expect((await run('set', items)).wishlistRemoved).toBe(1)
  })

  it('cada usuário importa só para a própria coleção', async () => {
    const a = await setup('google-a')
    const b = await setup('google-b')
    await a.run('set', [{ cardId: 'base1-25', quantity: 4 }])
    await b.run('set', [{ cardId: 'base1-25', quantity: 1 }])
    expect(await a.list()).toMatchObject([{ quantity: 4 }])
    expect(await b.list()).toMatchObject([{ quantity: 1 }])
  })
})
