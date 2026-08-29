# Constituição do Projeto — SIGEC

**Sistema Inteligente de Gestão e Otimização de Espaços Corporativos**

Versão: 1.1 · Status: ativa

Este documento tem precedência sobre qualquer outra especificação, plano ou tarefa. Se
uma implementação conflitar com um artigo abaixo, a implementação está errada — não o
artigo. Alterar um artigo exige registrar a mudança no fim deste arquivo.

---

## Artigo I — O motor é uma função pura

O algoritmo de alocação vive em `src/engine/`, não conhece HTTP, banco de dados, React
nem variáveis de ambiente. Assinatura:

```ts
allocate(input: AllocationInput, params: EngineParams): AllocationResult
```

Nada entra além de `input` e `params`. Nada sai além de `AllocationResult`. Consequência
prática: todo teste do motor roda em milissegundos, sem subir servidor nem banco.

## Artigo II — Determinismo obrigatório

Mesma entrada + mesmos parâmetros + mesma seed ⇒ **saída byte a byte idêntica**.

- Proibido `Math.random()` dentro do motor. Use o PRNG semeado de `src/engine/random.ts`.
- Proibido `Date.now()` dentro do motor. O timestamp entra por `params.now`.
- Toda ordenação precisa de desempate estável e explícito (último critério: `id` ascendente).
- **Nenhum critério de parada baseado em relógio pode influenciar a saída.** `maxIterations`
  é o único limite com efeito sobre o resultado. `timeBudgetMs` é válvula de segurança: se
  disparar, o motor devolve a melhor construção **completa** obtida até ali e marca
  `budgetExceeded: true`. O relógio entra por `params.clock`, injetado; o padrão é um
  relógio constante que nunca dispara, e é o usado em todos os testes.
- A **duração de execução é medida fora do motor**, na rota de API, e persistida na
  auditoria. O motor não se cronometra.

Um resultado com `budgetExceeded: true` é explicitamente **não reprodutível**, e o flag
existe para tornar essa exceção visível na auditoria. Fora dela, o determinismo é total.

Sem determinismo não existe teste metamórfico, não existe reprodução de auditoria e não
existe comparação entre versões. Este artigo não é negociável.

## Artigo III — Restrições rígidas nunca são violadas

Restrições classificadas como `HARD` são filtro de viabilidade, não penalidade de score.
Uma alocação que viola uma restrição rígida **não pode ser produzida** — nem com score
alto, nem "temporariamente", nem para melhorar indicador.

`AllocationResult.hardViolations` existe apenas como asserção de auditoria e deve ser
sempre `[]`. Se não for, é bug de severidade máxima.

## Artigo IV — Não esconder o fracasso

É proibido inflar métricas alocando equipes de forma inválida ou omitindo equipes do
denominador. Toda equipe não alocada aparece em `unallocated[]` com:

1. código de motivo (enum);
2. descrição legível;
3. encaminhamento sugerido, computado — não texto genérico.

Uma taxa de alocação de 82% com 5 exceções bem diagnosticadas vale mais que 100%
fabricado.

## Artigo V — Nenhuma recomendação sem justificativa

Toda entrada em `allocations[]` carrega um objeto `explanation` preenchido, contendo no
mínimo: ocupação prevista, verificação de cada restrição aplicável, número de alternativas
avaliadas e até as 3 melhores alternativas rejeitadas com seus scores. Alocação sem
justificativa é dado inválido e deve falhar na validação de schema.

`alternativesEvaluated` conta **todas as candidatas pontuadas, inclusive a escolhida** — é
sempre ≥ 1. `topAlternatives` tem de 0 a 3 itens: quando só havia uma candidata viável, o
array é vazio e isso é uma justificativa legítima, não uma lacuna.

A verificação de cada restrição tem três estados: **atendida**, **não atendida** e **não
aplicável**. "Não atendida" existe só para restrições flexíveis — e existe porque a
alternativa era pior: sem ela, uma preferência sacrificada teria de se disfarçar de "não
aplicável" ou desaparecer da lista, e a justificativa passaria a informar o que se ganhou
omitindo o que se perdeu. Quando há restrição flexível não atendida, a frase-resumo precisa
citá-la. Justificativa que esconde o custo da escolha não cumpre este artigo.

Corolário operacional: nenhuma etapa do motor pode mover uma alocação depois de a
explicação ter sido produzida. Se uma fase futura reposicionar equipes, ela é responsável
por recomputar as explicações afetadas.

## Artigo VI — A decisão final é humana

O sistema recomenda; o Coordenador Geral decide. Aceitar, rejeitar, sobrescrever
manualmente e reexecutar são operações de primeira classe. Toda sobrescrita manual é
registrada com autor, horário, valor anterior, valor novo e justificativa. Uma sobrescrita
que violaria restrição rígida é aceita, mas **marcada** como `overridesHardConstraint:
true` — o sistema avisa, não bloqueia o humano.

## Artigo VII — Toda execução é auditável

Nenhuma recomendação chega ao usuário sem gerar um `OptimizationRun` persistido contendo:
usuário, timestamp, versão do motor, hash do snapshot de entrada, parâmetros (pesos,
seed, orçamento de tempo), métricas de saída e duração. Registros de execução são
imutáveis — sem `UPDATE`, sem `DELETE`. **Sem exceção.**

Consequência: aceite e rejeição (RF-14) não são campos do run. São novos registros em
`RunDecision`, também append-only. A primeira decisão de um run vale; a segunda é
rejeitada com 409. O mesmo vale para sobrescritas, que vivem em `Override`.

A tabela `CurrentAllocation` — ponteiro para o run vigente — é a única mutável do domínio
de execução, e não fere este artigo: ela não guarda histórico, e a sequência completa de
qual run esteve vigente e quando é reconstruível a partir de `RunDecision`.

## Artigo VIII — Critérios de aceitação são executáveis

Um critério de aceitação que não corresponde a um teste automatizado é uma opinião. Cada
`AC-xx` da especificação referencia o arquivo e o nome do teste que o verifica. A tabela
de rastreabilidade em `03-test-strategy.md` deve estar completa antes da demonstração.

## Artigo IX — Sem oráculo exato, testamos relações

Na escala real do problema não sabemos qual é a alocação ótima, e nenhuma referência
externa nos diz. Portanto a suíte principal do motor é composta por invariantes e testes
metamórficos sobre cenários gerados, não por saídas esperadas fixas. Testes com saída fixa
são permitidos apenas em cenários pequenos (≤ 5 equipes) onde a solução ótima é
verificável à mão.

O motor é uma heurística: não garantimos otimalidade nem monotonicidade estrita. Relações
metamórficas que dependem de monotonicidade são assertivas **estatísticas** sobre um corpus
fixo, com limiar e tolerância versionados — e a taxa de conformidade é publicada como
indicador de qualidade. Medir o afastamento é obrigatório; fingir que ele não existe é
proibido.

**Garantia mínima, essa sim absoluta:** o motor nunca entrega solução pior que a estratégia
que ele substitui, no indicador que mais importa ao cliente. A seleção do vencedor do
portfólio só considera candidatas que alocam **pelo menos tantas equipes quanto o first-fit**
— a heurística ingênua que representa a alocação manual de hoje. Um sistema que se propõe a
substituir um processo humano não pode, em nenhum cenário, deixar mais equipes sem sala do
que ele. Otimalidade é aspiração; não regredir é obrigação.

## Artigo X — O pipeline é o portão

`main` só recebe código que passou por lint, typecheck, testes e build no CI. Teste que
falha não é comentado, marcado como `skip` nem tem sua asserção afrouxada para passar —
ou o código é corrigido, ou o teste está errado e a correção do teste é justificada no PR.

## Artigo XI — Responsabilidade sobre código gerado por IA

Usar IA para gerar código é obrigatório neste desafio e não transfere responsabilidade.
Regra operacional: nenhum trecho entra no repositório sem que alguém da equipe consiga
explicar, sem consultar a ferramenta, **por que ele funciona** e **em que condição ele
quebra**. O motor de alocação (`src/engine/`) exige revisão linha a linha.

## Artigo XII — MVP demonstrável acima de completude

Prazo de uma semana. Diante da escolha entre uma funcionalidade a mais e um mecanismo de
confiança (teste, explicabilidade, auditoria, observabilidade) funcionando de ponta a
ponta, escolha sempre o mecanismo de confiança. O critério central do desafio é
justificar por que confiar na recomendação — não a quantidade de telas.

---

## Registro de emendas

Decisões registradas em `05-decisoes-arquiteturais.md`, com problema, alternativa
descartada e motivo. Este registro guarda apenas o que tocou a constituição.

| Data | Artigo | Mudança | Motivo |
|------|--------|---------|--------|
| — | — | versão inicial (1.0) | — |
| 2026-08-28 | II | `maxIterations` é o único critério de parada com efeito sobre a saída; `timeBudgetMs` vira válvula de segurança com flag `budgetExceeded`; relógio injetado por `params.clock`; duração medida fora do motor | A parada por relógio do plano §5 tornava a saída dependente de máquina e carga, destruindo AC-07 e MR-07 (D-02) |
| 2026-08-28 | V | `alternativesEvaluated` conta todas as candidatas pontuadas, inclusive a escolhida; `topAlternatives` aceita de 0 a 3 itens; nenhuma fase pode mover alocação após produzir explicação | INV-05 era insatisfazível quando havia uma única candidata viável, e a busca local invalidava silenciosamente as explicações (D-16, D-03) |
| 2026-08-28 | VII | Imutabilidade sem exceção; `decision`/`decidedAt` saem do run e viram tabela `RunDecision` append-only; `CurrentAllocation` declarada como ponteiro, não histórico | O plano §3 abria exceção de `UPDATE` que contradizia o teste "nenhum `UPDATE` é aceito" (D-09, D-13) |
| 2026-08-28 | IX | Removidas as dimensões específicas ("87 equipes e 108 salas"); acrescentada a regra de que relações monotônicas são assertivas estatísticas com limiar e tolerância versionados | As dimensões divergiam entre quatro documentos, e MR-01/04/05 exigiam do guloso uma monotonicidade que ele não tem (D-19, D-04) |
| 2026-08-28 | IX | Acrescentada a garantia mínima absoluta: o vencedor do portfólio nunca aloca menos equipes que o first-fit da mesma execução | O portfólio maximizava só `J`, e uma solução de `J` maior podia alocar uma equipe a menos — um sistema que substitui processo humano não pode regredir no indicador central (D-22) |
| 2026-08-29 | V | `ConstraintCheck` ganha `severity` e o status `NOT_MET`, aceito só em restrição SOFT; a frase-resumo precisa citar a restrição flexível sacrificada | Com `PASS`/`NOT_APPLICABLE` apenas, uma restrição SOFT não atendida virava "não aplicável" ou sumia dos checks, e o usuário lia "tudo atendido" numa alocação que quebrou o que o setor pediu (D-27) |
| 2026-08-28 | I | `noUncheckedIndexedAccess` obrigatório no `tsconfig.json`; acesso indexado exige tratamento explícito de `undefined`, e o operador `!` é proibido para silenciá-lo | `strict` puro não protege índice fora de faixa, e o motor indexa slots e candidatas intensamente; ligada com `src/engine/` ainda vazio, quando o custo é zero (D-24) |

**Congelamento.** As especificações estão congeladas desde 2026-08-28. Nenhuma mudança de
spec ocorre sem emenda formal registrada em `05-decisoes-arquiteturais.md` **e** neste
registro.
