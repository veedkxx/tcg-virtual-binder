# Sprint 9: estatísticas e dados

Branch: `sprint-9`, a partir de `revisao-codigo` (revisão do código, que sai de `master`).

## Estatísticas

- Aba "Estatísticas" junto de "Minha coleção": total de cartas, diferentes, repetidas e coleções;
  progresso por coleção; divisão por tipo, raridade, variante, artista, condição e idioma.
- Cada linha abre a coleção já filtrada. Tudo é calculado no navegador, sem rota nova.
- Raridade não é traduzida: "Comum" e "Common" aparecem separadas, como já era no filtro.

## CSV

- "Exportar CSV" baixa a coleção inteira (sem os filtros da tela), separada por ";" para abrir direto
  no Excel em português.
- Colunas lidas ao importar: `id_carta` (obrigatória), `idioma`, `variante`, `condicao` e
  `quantidade`. As outras são só para leitura. Aceita ";", "," ou tab.
- Cópia que já existe: usar a quantidade do arquivo (padrão, pode repetir sem duplicar) ou somar.
  Importar nunca remove cartas.
- Linhas com problema aparecem com o número e o motivo; as que falharam podem ser tentadas de novo.
- O app envia lotes de 25. Carta nova é conferida no TCGdex; cópia que já existe, não.
- Arquivos de outros apps não têm o id do TCGdex e ainda não são aceitos.

## Deploy

Sem migration nova.
