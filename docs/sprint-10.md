# Sprint 10: scanner

Branch: `sprint-10`, a partir de `master`.

## Como funciona

- Botão "Escanear" ao lado da busca (`/scan`). A câmera lê o número de baixo da carta ("025/198",
  "TG05/TG30", "SWSH050"), o app acha a carta no catálogo e abre o formulário de adicionar à coleção.
- Depois de adicionar, volta a escanear. A carta que acabou de ser lida não vale de novo enquanto
  não sair da frente da câmera.
- Sem câmera (ou se ela não ler), dá para digitar o número.
- Procura no idioma escolhido no cabeçalho.

## Coleção

- O símbolo impresso **não** é lido. O total ("/198") aponta a coleção; quando mais de uma tem o
  mesmo total, o app compara a imagem da câmera com a de cada carta e põe a mais parecida primeiro.
  As outras aparecem com o símbolo da coleção, para conferir.
- Rota nova: `GET /api/cards/by-number`. Coleções do Pokémon TCG Pocket ficam de fora.

## Leitura

- Tesseract no próprio aparelho: a imagem da câmera não é enviada. Uns 7 MB, servidos pelo app e
  baixados só ao abrir o scanner.
- Um número lido errado pode existir no catálogo, então a imagem precisa confirmar ou a leitura se
  repetir (`src/hooks/useCardScanner.ts`).
- Teste com câmera simulada e 27 cartas em inglês, de 1999 a 2026: 25 certas, quase todas em 1 a 2
  segundos. Difíceis: número branco sobre arte clara (ex.: `sv05-123`, `SWSH050`).

## Limites

- Promos com sigla só são achadas nas séries BW, XY, SM, SWSH, SVP e MEP.
- A Coleção Clássica de Celebrações repete o número da carta original e leva à original.

## Deploy

Sem migration nova. A câmera exige HTTPS (na Vercel já é; em desenvolvimento, `localhost` funciona).

## Ajuste de foco (teste em um Galaxy A54)

No primeiro teste em celular a câmera não focou na carta. O que mudou:

- A tela abre com zoom de 2x: a carta fica a uns 20 cm, e não colada na câmera. Dá para usar 1x ou 3x.
- Se a lente aberta não tem foco automático, o app procura outra traseira que tenha. "Trocar lente"
  aparece quando há mais de uma. Tocar na imagem refaz o foco, se o navegador permitir.
- "Tirar foto" usa a câmera do próprio celular e lê o número na foto (7 de 8 fotos simuladas).
