# Apresentação — respostas às cinco perguntas

> **Ressalva de origem.** O texto literal do §21 do enunciado não está neste repositório. A
> única pergunta citada nas specs é a de número 4, transcrita em `03-test-strategy.md` §5:
> *"como sabemos que uma nova versão não piorou a solução?"*. As demais foram reconstruídas a
> partir do que os próprios documentos tratam como pergunta central do desafio. **Confira o
> enunciado e ajuste o enunciado das perguntas** — as respostas e os números continuam
> válidos.

Cada resposta cabe em 3 a 5 linhas faladas e está ancorada em número e arquivo.

---

## 1. Por que confiar nesta recomendação?

Porque ela vem com a conta aberta. Cada alocação traz a verificação de cada restrição com os
**números da decisão** — `"42 ≤ 42"`, não "capacidade suficiente" —, quantas candidatas foram
pontuadas (17 no exemplo capturado), as três melhores rejeitadas com seus scores, e o fator
que decidiu. E quando algo foi sacrificado, a frase diz: *"Melhor aproveitamento entre as
candidatas: ocupação de 100%. **Em troca, abriu mão de** MAX_OCCUPANCY_RATIO (42/42 = 100% >
95%)"*. O Coordenador Geral não precisa acreditar; ele confere.

📎 [`docs/evidencias/01-explicabilidade.md`](evidencias/01-explicabilidade.md) ·
`src/engine/greedy.ts` · tela `/alocacao`

## 2. Como vocês garantem que o sistema não viola as restrições rígidas?

Restrição rígida **filtra candidatas antes do score**, nunca vira penalidade — uma alocação
que a viola não chega a ser produzida. Isso é verificado por INV-02 sobre 200 cenários
gerados: `hardViolations` sempre vazio, medido **0** também sobre o seed. O schema fecha o
outro lado: `NOT_MET` em restrição rígida é **impossível por construção**, porque uma alocação
que violasse `HARD` não existiria para ter justificativa. A única forma de produzir uma
violação é a sobrescrita humana — e ela sai marcada, avisada e registrada na auditoria.

📎 `tests/engine/invariants.test.ts › INV-02` · `src/engine/schema.ts` ·
[`docs/evidencias/02-governanca.md`](evidencias/02-governanca.md)

## 3. Como se testa um otimizador sem saber qual é a resposta certa?

Não sabemos a alocação ótima para 85 equipes e 110 salas, e nenhuma referência externa nos
diz. Então não comparamos com a resposta: verificamos **propriedades**. Treze invariantes que
toda saída válida obedece sempre, sobre 200 cenários gerados; e sete relações metamórficas que
dizem como a saída **deve mudar** quando a entrada muda de forma conhecida — acrescentar uma
sala não deve reduzir alocações, renomear tudo não deve mudar nada. São 236 testes, e a suíte
do motor roda em 0,9 segundo.

📎 [`docs/evidencias/03-testes.md`](evidencias/03-testes.md) · `specs/03-test-strategy.md` §1

## 4. Como sabemos que uma nova versão não piorou a solução?

Medindo contra uma referência estável a cada push. O CI compara o motor com o baseline
*first-fit* em 50 cenários e publica os números: delta médio de **+1,57 ponto** de `J`,
distribuição de qual construção venceu, e a taxa de conformidade de cada relação metamórfica —
hoje entre **96,7% e 100%**. Uma relação que caia para 91% **ainda passa** no build; é
justamente essa queda que precisa ficar visível antes de virar reprovação. E há uma garantia
absoluta por trás: a solução entregue **nunca é pior que o first-fit**, nem em `J` nem em
equipes alocadas (D-22).

📎 `tests/engine/baseline-comparison.test.ts` ·
[`docs/evidencias/04-observabilidade.md`](evidencias/04-observabilidade.md)

## 5. Como vocês mantêm controle sobre o código gerado por IA?

Pelo Artigo XI: nada entra sem que alguém explique por que funciona e em que condição quebra —
e pela suíte, que encontra o que a leitura não encontra. O caso concreto é a **MR-03**: ela
falhou apontando `A` saltando de 0,4375 para 0,5625 **só por inverter os arrays de entrada**.
A causa era sutil — a construção *first-fit* percorre na ordem de cadastro por desenho, e
quando ela vencia o portfólio essa dependência vazava para o resultado. Nenhuma revisão de
código teria pego: a ordem do array não aparece como decisão em lugar nenhum. Corrigimos na
origem, normalizando a entrada por `id`. Seis outros defeitos vieram do mesmo jeito, e as 29
decisões de projeto estão registradas com a alternativa descartada e o motivo.

📎 `tests/engine/metamorphic.test.ts › MR-03` · `src/engine/index.ts` ·
`specs/05-decisoes-arquiteturais.md`

---

## Se perguntarem o que não funcionou

Responda antes que perguntem — é mais forte.

**"O first-fit ganhou de vocês."** Sim, neste seed. 72,14 contra 63,60 da melhor ordenação, e
ele vence em 33 de 50 cenários gerados. A diferença está em `P` e `S`: nossa ordenação
prioriza equipes críticas e, ao fazê-lo, espalha os pares de proximidade. Tentamos corrigir
agrupando os pares na fila, medimos, **piorou**, e registramos em D-29 com a tabela. Não
mexemos nos pesos para inverter o placar — `J` define o que "melhor" significa, e ajustá-lo
depois de ver o resultado inverte a ordem das coisas. O que o portfólio entrega hoje é a
garantia de não regredir, e isso é real.

**"Um dos códigos de motivo não aparece."** `BLOCKED_BY_SECTOR_SEPARATION` é produzido por 4
das 5 construções, mas não pela vencedora. Está comprovado por teste determinístico, não pela
execução do seed. Está no README como limitação, não escondido.

**"O CI nunca rodou."** Verdade. Foi validado comando a comando localmente e num clone limpo,
e as duas quebras deliberadas estão documentadas — mas sem remoto não há aba Actions nem
proteção de branch, e sem proteção o pipeline é decorativo. É a primeira coisa a fazer.

---

## Números para ter na ponta da língua

| | |
|---|---|
| Alocadas / J | **72/85 (84,7%)** · **72,14** |
| Ocupações | `O` 89,7% · prédio 51,9% · 305 assentos ociosos |
| Violações rígidas | **0** |
| Testes | **236** — 198 unit · 34 api · 4 perf |
| `test:unit` | 0,9 s (meta: 90 s) |
| Benchmark | p95 **39 ms** (limite: 3.000 ms) |
| Conformidade metamórfica | 96,7% a 100% |
| Delta sobre o first-fit | +1,57 ponto de `J` em 50 cenários |
| Decisões registradas | 29, com alternativa descartada e motivo |
