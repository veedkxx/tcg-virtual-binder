import { useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Camera, CameraOff, Loader2, LogIn, ScanLine, SwitchCamera } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cardNumberLabel, findCardNumbers } from '../../shared/cardNumber'
import { LANGUAGE_LABELS } from '../../shared/languages'
import type { NumberedCard } from '../../shared/schemas'
import { AddCopyForm } from '@/components/AddCopyForm'
import { CardImage } from '@/components/CardImage'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { loginUrl, useAuth } from '@/hooks/useAuth'
import { useCamera, ZOOMS, type CameraState } from '@/hooks/useCamera'
import { useCard } from '@/hooks/useCards'
import { useCardScanner, useFindByNumber, type ScanResult } from '@/hooks/useCardScanner'
import { useCollection } from '@/hooks/useCollection'
import { toastError } from '@/lib/errors'
import { proxied } from '@/lib/images'
import { FRAME_SCALE } from '@/lib/scanImage'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/store/ui'

const CAMERA_PROBLEMS: Partial<Record<CameraState, string>> = {
  denied: 'O navegador bloqueou a câmera. Libere o acesso nas permissões do site e recarregue.',
  missing: 'Nenhuma câmera disponível neste aparelho ou navegador.',
  error: 'A câmera parou de responder. Feche outros apps que a usem e recarregue.',
}

export function ScanPage() {
  const { videoRef, state: camera, zoom, setZoom, digitalZoom, refocus, nextLens } = useCamera()
  const [result, setResult] = useState<ScanResult | null>(null)
  const [readingPhoto, setReadingPhoto] = useState(false)
  const scanner = useCardScanner(
    videoRef,
    digitalZoom,
    camera === 'ready' && !result && !readingPhoto,
    setResult,
  )
  const language = useUiStore((s) => s.language)

  const status = scanner.failed
    ? 'O leitor não carregou. Recarregue a página ou digite o número.'
    : scanner.loading || camera === 'starting'
      ? 'Preparando a câmera e o leitor…'
      : scanner.offline
        ? 'Não consegui consultar o catálogo. Tentando de novo…'
        : scanner.sameCard
          ? 'Esta carta você acabou de escanear. Coloque a próxima.'
          : scanner.struggling
            ? 'Ainda não consegui ler. Se a imagem estiver embaçada, afaste a carta e aumente o zoom, ou use “Tirar foto”. Confira também se o idioma escolhido é o da carta.'
            : 'Segure a carta a uns 20 cm e encaixe na moldura, com o número de baixo nítido.'

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/">
          <ArrowLeft /> Voltar à busca
        </Link>
      </Button>
      <h1 className="text-2xl font-bold">Escanear carta</h1>

      {/* O vídeo continua montado com o resultado na tela: voltar a escanear é imediato. */}
      <div className={cn('mx-auto max-w-sm space-y-3', result && 'hidden')}>
        <div className="relative aspect-[63/88] overflow-hidden rounded-xl bg-muted">
          <video
            ref={videoRef}
            playsInline
            muted
            onClick={() => void refocus()}
            className="size-full object-cover"
            style={{ transform: `scale(${digitalZoom})` }}
          />
          {CAMERA_PROBLEMS[camera] ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm">
              <CameraOff className="size-8 text-muted-foreground" />
              {CAMERA_PROBLEMS[camera]}
            </div>
          ) : (
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-white shadow-[0_0_0_999px_rgb(0_0_0/0.45)]"
              style={{ width: `${FRAME_SCALE * 100}%`, height: `${FRAME_SCALE * 100}%` }}
            />
          )}
        </div>
        {!CAMERA_PROBLEMS[camera] && (
          <p role="status" className="flex items-center justify-center gap-2 text-center text-sm">
            {!scanner.failed && <Loader2 className="size-4 shrink-0 animate-spin" />}
            {status}
          </p>
        )}
        {camera === 'ready' && (
          <div role="group" aria-label="Zoom" className="flex justify-center gap-2">
            {ZOOMS.map((z) => (
              <Button
                key={z}
                size="sm"
                variant={z === zoom ? 'default' : 'outline'}
                aria-pressed={z === zoom}
                onClick={() => setZoom(z)}
              >
                {z}x
              </Button>
            ))}
            {nextLens && (
              <Button size="sm" variant="outline" onClick={nextLens}>
                <SwitchCamera /> Trocar lente
              </Button>
            )}
          </div>
        )}
        <PhotoButton
          disabled={scanner.loading || scanner.failed}
          busy={readingPhoto}
          onBusy={setReadingPhoto}
          read={scanner.readPhoto}
          onFound={setResult}
        />
        <NumberForm onFound={setResult} />
        <p className="text-center text-xs text-muted-foreground">
          Procurando cartas em {LANGUAGE_LABELS[language].toLowerCase()}. A imagem da câmera não sai
          do seu aparelho.
        </p>
      </div>

      {result && (
        <Found
          key={cardNumberLabel(result.number)}
          result={result}
          onAgain={() => setResult(null)}
        />
      )}
    </div>
  )
}

/**
 * Alternativa ao vídeo: a câmera do próprio celular, que foca melhor e troca de lente sozinha.
 */
function PhotoButton({
  disabled,
  busy,
  onBusy,
  read,
  onFound,
}: {
  disabled: boolean
  busy: boolean
  onBusy: (busy: boolean) => void
  read: (file: Blob) => Promise<ScanResult | null>
  onFound: (result: ScanResult) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    onBusy(true)
    setMessage(null)
    try {
      const result = await read(file)
      if (result) onFound(result)
      else
        setMessage(
          'Não achei o número na foto. Tente com a carta reta, ocupando quase toda a foto.',
        )
    } catch {
      setMessage('Não consegui ler esta foto. Tente de novo ou digite o número.')
    } finally {
      onBusy(false)
      // Sem limpar, escolher o mesmo arquivo de novo não avisa.
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="space-y-1.5">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      <Button
        variant="outline"
        className="w-full"
        disabled={disabled || busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Camera />}
        {busy ? 'Lendo a foto…' : 'Tirar foto'}
      </Button>
      {message && <p className="text-sm text-destructive">{message}</p>}
    </div>
  )
}

/** Alternativa à câmera: digitar o número que está embaixo da carta. */
function NumberForm({ onFound }: { onFound: (result: ScanResult) => void }) {
  const find = useFindByNumber()
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const language = useUiStore((s) => s.language)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const number = findCardNumbers(text)[0]
    if (!number) {
      setMessage('Digite como está na carta, por exemplo 025/198 ou SWSH050.')
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const cards = await find(number)
      if (cards.length > 0) onFound({ number, cards })
      else {
        const name = LANGUAGE_LABELS[language].toLowerCase()
        setMessage(`Nenhuma carta ${cardNumberLabel(number)} em ${name}.`)
      }
    } catch (err) {
      toastError(err as Error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-1.5">
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ou digite o número (025/198)"
          aria-label="Número da carta"
          autoComplete="off"
        />
        <Button type="submit" variant="outline" disabled={busy || !text.trim()}>
          Procurar
        </Button>
      </div>
      {message && <p className="text-sm text-destructive">{message}</p>}
    </form>
  )
}

function Found({ result, onAgain }: { result: ScanResult; onAgain: () => void }) {
  const [card, setCard] = useState<NumberedCard>(result.cards[0]!)
  const top = useRef<HTMLDivElement>(null)

  return (
    <div ref={top} className="space-y-6">
      <div className="grid gap-6 sm:grid-cols-[220px_1fr]">
        <CardImage src={card.imageUrl} alt={card.name} eager className="mx-auto max-w-56" />
        <div className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">{card.name}</h2>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <SetSymbol card={card} />
              {card.set.name} · {cardNumberLabel(result.number)}
            </p>
          </div>
          <AddScanned key={card.id} card={card} onAdded={onAgain} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onAgain}>
              <ScanLine /> Escanear outra
            </Button>
            <Button asChild variant="ghost">
              <Link to={`/cards/${encodeURIComponent(card.id)}`}>Ver a carta</Link>
            </Button>
          </div>
        </div>
      </div>

      {result.cards.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">
            Mais de uma coleção tem esse número. Confira pelo símbolo:
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {result.cards.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === card.id}
                onClick={() => {
                  setCard(c)
                  top.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                }}
                className={cn(
                  'space-y-1 rounded-xl border p-2 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  c.id === card.id && 'border-primary',
                )}
              >
                <CardImage src={c.imageUrl} alt="" />
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <SetSymbol card={c} />
                  <span className="truncate">{c.set.name}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Símbolo da coleção, em fundo claro (muitos são pretos e sumiriam no tema escuro). */
function SetSymbol({ card }: { card: NumberedCard }) {
  const src = proxied(card.set.symbolUrl)
  const [broken, setBroken] = useState(false)
  if (!src || broken) return null
  return (
    <img
      src={src}
      alt=""
      onError={() => setBroken(true)}
      className="size-6 shrink-0 rounded bg-white object-contain p-0.5"
    />
  )
}

function AddScanned({ card, onAdded }: { card: NumberedCard; onAdded: () => void }) {
  const { user, isLoading } = useAuth()
  const collection = useCollection()
  const detail = useCard(card.id)
  const owned = (collection.data?.items ?? [])
    .filter((i) => i.cardId === card.id)
    .reduce((sum, i) => sum + i.quantity, 0)

  if (isLoading || detail.isPending) return <Skeleton className="h-24 w-full" />
  if (detail.isError) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-destructive">{detail.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => detail.refetch()}>
          Tentar de novo
        </Button>
      </div>
    )
  }
  if (!user) {
    return (
      <Button asChild>
        <a href={loginUrl('/scan')}>
          <LogIn /> Entrar para adicionar à coleção
        </a>
      </Button>
    )
  }
  return (
    <div className="space-y-3">
      {owned > 0 && (
        <p className="text-sm text-muted-foreground">
          Você já tem {owned} {owned === 1 ? 'cópia' : 'cópias'} desta carta.
        </p>
      )}
      <AddCopyForm
        key={`${card.id}-${detail.data.language}`}
        card={detail.data}
        disabled={collection.isPending}
        onAdded={onAdded}
      />
    </div>
  )
}
