# Decisões Arquiteturais — SIGEC

Versão: 1.0 · Data: 2026-08-28 · Status: aprovadas

Registro das decisões tomadas na revisão de consistência entre `01-specification.md`,
`02-technical-plan.md` e `03-test-strategy.md`. Cada entrada descreve o problema
encontrado, a decisão, a alternativa descartada e o motivo da escolha.

Este arquivo é entregável: é a evidência de que as divergências entre os documentos foram
resolvidas por decisão explícita, e não por improviso durante a implementação (Artigo XI).

| ID | Decisão | Documentos afetados |
|---|---|---|
| D-01 | Slot exclusivo por turno | 01 §3.3, §3.4, RN-02, RN-03 · 02 §5 · 03 §3 |
| D-02 | Parada determinística e duração medida fora do motor | 00 Art. II · 02 §5, §6 · 03 §4 |
| D-03 | Portfólio multi-start no lugar da busca local | 02 §2, §5 · 04 Fases 1 e 3 |
| D-04 | Relações metamórficas estatísticas sobre corpus fixo | 03 §4 |
| D-05 | MR-02 sobre métricas independentes do conjunto de restrições | 03 §4 |
| D-06 | `O` calculada por slot | 02 §4 · 03 §3 |
| D-07 | Avaliadores estáticos × dinâmicos e dois estados de diagnóstico | 01 §3.4, RF-12 · 02 §5 |
| D-08 | Fórmulas dos termos do score local | 02 §4 |
| D-09 | `RunDecision` append-only, sem exceção ao Artigo VII | 00 Art. VII · 02 §3, §6 · 03 §8 |
| D-10 | Três métricas de ocupação nomeadas e distintas | 01 RF-18 · 02 §4 |
| D-11 | Equipes representam a população que disputa espaço compartilhado | 01 §1, RF-18 · 02 §8 |
| D-12 | `reservedForSectorId` é singular | 01 §3.1, RF-05, RN-06 |
| D-13 | `CurrentAllocation` e endpoint de validação | 01 RF-15, RF-17 · 02 §3, §6 |
| D-14 | `strategy` e `isBaseline` no run; métricas excluem baseline | 02 §3, §6 · 01 AC-13 |
| D-15 | Pesos são constante versionada, fora da API | 02 §4, §6 |
| D-16 | `alternativesEvaluated` conta todas as candidatas pontuadas | 00 Art. V · 02 §6 · 03 §3 |
| D-17 | Perfil `TEST_PARAMS` e orçamento de tempo da suíte | 03 §7, §12 |
| D-18 | Novos critérios AC-10 a AC-13 | 01 §6 · 03 §3, §9 |
| D-19 | Dimensões padronizadas (seed e benchmark) | 00 Art. IX · 01 AC-06 · 02 §8 · 03 §1, §7 |
| D-20 | Tipos de `hardViolations`, `status` e `EngineParams` | 02 §3, §6 |
| D-21 | Portão único para T-001 e T-002 | CLAUDE.md · 04 Fase 0 |
| D-22 | Regra de dominância na seleção do vencedor do portfólio | 00 Art. IX · 01 RF-09, AC-05 · 02 §5, §6 · 03 §3, §5, §9 |
| D-23 | `/salas` somente-leitura; `/equipes` e `/restricoes` editáveis no essencial | 04 Fase 4 |
| D-24 | `noUncheckedIndexedAccess` ligado desde o andaime | 00 Art. I · CLAUDE.md · `tsconfig.json` |
| D-25 | Imutabilidade por trigger no banco, não por convenção da camada de dados | 00 Art. VII · 02 §3 · 03 §8 · `prisma/migrations/*/migration.sql` |
| D-26 | A regra do Artigo I cobre o client gerado em `src/generated` | 00 Art. I · CLAUDE.md · `eslint.config.mjs` |
| D-28 | `REQUIRE_RESOURCE` e `REQUIRE_ACCESSIBILITY` são implícitas, derivadas da Team | 01 §3.4 · 03 §3 · `engine/constraints.ts`, `prisma/seed.ts` |
| D-29 | Observação empírica: o first-fit é competitivo neste seed | 05 (só registro) · README |
| D-27 | `NOT_MET` na justificativa: restrição SOFT sacrificada tem onde ser registrada | 00 Art. V · 01 RF-10, RF-11, AC-11 · 03 §3 · `engine/types.ts`, `engine/schema.ts` |

---

## D-01 — A sala é exclusiva por turno

**Problema.** `01-specification.md` §3.4 definia `NO_TIME_CONFLICT` como "turnos sobrepostos
na mesma sala são proibidos", enquanto RN-03 mandava somar as pessoas das equipes do mesmo
turno e o plano §5 falava em "capacidade remanescente no turno". Um documento descrevia a
sala como recurso exclusivo, o outro como recipiente compartilhado. São motores diferentes.

**Decisão.** A unidade de alocação é o **slot** `(sala, turno)`. Cada sala tem dois slots:
`(sala, MORNING)` e `(sala, AFTERNOON)`. Um slot recebe **no máximo uma equipe**. Uma equipe
`FULL_DAY` ocupa os dois slots da sala. `NO_TIME_CONFLICT` passa a significar "um slot, uma
equipe".

**Alternativa descartada.** Slot como bin com capacidade remanescente, permitindo duas ou
mais equipes do mesmo turno na mesma sala.

**Motivo.** O compartilhamento de sala no mesmo turno não corresponde ao domínio — duas
equipes distintas dividindo uma sala de reunião ao mesmo tempo é conflito, não otimização.
Além disso, o modelo de bin torna a função objetivo e o diagnóstico substancialmente mais
complexos, sem ganho demonstrável no prazo de uma semana.

**Consequências.** INV-01 (capacidade nunca excedida) deixa de ser a invariante central da
construção — o motor não consegue mais violá-la por soma. Ela permanece na suíte como
proteção contra regressão pela via da **sobrescrita manual** (RF-15), que é a única operação
capaz de produzir uma alocação acima da capacidade. A exclusividade passa a ser verificada
por INV-07.

## D-02 — Parada determinística; duração medida fora do motor

**Problema.** O plano §5 encerrava o refinamento por `timeBudgetMs`, isto é, por relógio.
Parada por tempo faz o número de iterações variar com a máquina e a carga, o que destrói o
Artigo II (saída byte a byte idêntica), AC-07 e MR-07. Em paralelo, a T-017 mandava
`allocate()` "medir duração", operação proibida pelo Artigo I (sem `Date.now()`).

**Decisão.**

1. `maxIterations` é o **único critério de parada com efeito sobre a saída**.
2. `timeBudgetMs` é válvula de segurança. Se disparar, o motor devolve a melhor construção
   **completa** obtida até ali e marca `budgetExceeded: true` no resultado.
3. O relógio entra por `params.clock`, função injetada. O padrão é um relógio constante
   (`() => params.now`), que nunca dispara — é o usado em todos os testes. A rota de API
   injeta o relógio real.
4. A **duração é medida na rota**, não no motor, e gravada no `OptimizationRun`.
5. Timestamps de negócio vêm de `params.now`.

**Alternativa descartada.** Manter `timeBudgetMs` como critério primário e relaxar o
Artigo II para "determinismo aproximado".

**Motivo.** Sem determinismo estrito não existem testes metamórficos, não existe reprodução
de auditoria e não existe comparação entre versões — três dos quatro mecanismos de confiança
do projeto. O Artigo II é explicitamente não negociável.

**Consequência assumida.** Um resultado com `budgetExceeded: true` **não é reprodutível**.
O flag é persistido na auditoria justamente para tornar essa exceção visível. Sob o relógio
constante dos testes, `budgetExceeded` é sempre `false` e o determinismo é total.

## D-03 — Portfólio multi-start no lugar da busca local

**Problema.** A busca local (`RELOCATE`/`SWAP`/`INSERT`) da Fase 3 original era a origem de
três problemas simultâneos: parada por tempo (D-02); invalidação das explicações — geradas
na fase gulosa e desatualizadas por qualquer movimento posterior, violando o Artigo V; e
custo de CI incompatível com uma suíte de ~460 execuções.

**Decisão.** O motor executa **K construções gulosas independentes** e retorna a de maior
`J`. Com `K = 5` (padrão): `first-fit`, a ordenação padrão, e três ordenações perturbadas
pelo PRNG semeado. A explicabilidade da construção vencedora é preservada **intacta**,
porque nenhuma alocação é movida depois de decidida.

**Alternativa descartada.** Manter a busca local recomputando todas as explicações ao final.

**Motivo.** Recomputar as explicações após os movimentos exige reconstruir o estado no
momento de cada decisão — trabalho comparável ao do próprio motor, para um ganho de qualidade
não demonstrado no prazo. O portfólio entrega diversificação de solução com determinismo
trivial e explicabilidade correta por construção.

**Consequências.** `J(portfólio) ≥ J(first-fit)` passa a valer **por construção**, já que o
first-fit é uma das candidatas — é isso que sustenta AC-05. MR-01, MR-04 e MR-05 continuam
sem garantia teórica, e por isso foram reformuladas em D-04. Registrado no README como
limitação conhecida: *o motor é uma heurística; não garantimos otimalidade nem monotonicidade
estrita, e medimos o quanto nos afastamos delas*.

## D-04 — Relações metamórficas monotônicas viram assertivas estatísticas

**Problema.** MR-01 ("adicionar uma sala não reduz `teamsAllocated`"), MR-04 (escala de
capacidade) e MR-05 ("as equipes restantes continuam alocadas") eram desigualdades estritas.
Nenhuma delas é propriedade de uma heurística gulosa: acrescentar uma sala muda a trajetória
da construção e pode reduzir a contagem final. Escritas como estavam, falhariam por
construção — e o Artigo X proíbe afrouxar a asserção depois do fato.

**Decisão.** MR-01, MR-04, MR-05 e a segunda cláusula de MR-06 passam a ser assertivas
estatísticas sobre um **corpus fixo de 30 cenários** (`fast-check` com seed fixa e `numRuns`
fixo, para que o corpus seja idêntico a cada execução):

- a relação vale em **≥ 90%** dos cenários;
- nas falhas, o desvio nunca excede **ε = 1 equipe** (MR-01, MR-04, MR-05, MR-06) ou
  **ε = 1,0 ponto de `J`**;
- a taxa de conformidade é impressa no log do CI como indicador de qualidade e registrada
  no README.

Aumentar ε ou baixar o limiar de 90% exige justificativa no PR.

**Alternativa descartada.** Dar ao motor uma garantia de monotonicidade — guardar a melhor
solução conhecida entre execuções e nunca retornar pior.

**Motivo.** Essa garantia exigiria estado entre execuções, o que quebra o Artigo I (função
pura). Medir e publicar a taxa de conformidade é mais honesto do que fingir uma propriedade
que a heurística não tem — e transforma a limitação em indicador observável de degradação.

**Nota.** MR-03 (invariância a rótulos e permutação) e MR-07 (determinismo) **permanecem
estritas**: são propriedades do motor, não da heurística, e falha nelas é bug.

## D-05 — MR-02 compara apenas métricas independentes do conjunto de restrições

**Problema.** MR-02 comparava `J(T(S)) ≥ J(S) − ε` ao desativar uma restrição. Mas desativar
uma restrição SOFT muda o **denominador** de `S` ("SOFT atendidas ÷ total ativas") e, no caso
de `TEAM_PROXIMITY`, o de `P`. Com 3 SOFT ativas e 2 atendidas, remover uma atendida leva `S`
de 0,667 para 0,50 — queda de 1,67 ponto de `J` **por definição**, sem nenhum comportamento
heurístico envolvido. Com `P` (peso 0,15) o efeito chega a 7,5 pontos. ε = 1,0 não cobria
isso: a relação comparava duas funções objetivo diferentes.

**Decisão.** MR-02 asserta apenas sobre `teamsAllocated` (com a tolerância de D-04) e sobre
`O`. A comparação de `J` sai da relação.

**Alternativa descartada.** Congelar o denominador no conjunto de restrições original, para
manter `J` comparável entre as duas execuções.

**Motivo.** Congelar o denominador produziria uma métrica que não corresponde a nenhuma
execução real do sistema, útil apenas para o teste. `teamsAllocated` e `O` são grandezas
físicas — equipes e assentos — e não mudam de definição quando uma restrição é desativada.

## D-06 — `O` é calculada por slot

**Problema.** `O = Σ pessoas alocadas ÷ Σ capacidade das salas utilizadas` podia ultrapassar
1 no modelo compartilhado, quebrando INV-08 e a normalização 0–100 de `J`.

**Decisão.** `O = Σ pessoas nos slots ocupados ÷ Σ capacidade dos slots ocupados`, com slot
= `(sala, turno)`. Uma equipe `FULL_DAY` conta em dois slots, no numerador e no denominador.
Isso garante `O ∈ (0, 1]`.

**Alternativa descartada.** Manter o denominador por sala e tolerar `O > 1`.

**Motivo.** Uma métrica componente fora de [0,1] invalida a interpretação de `J` como nota de
0 a 100, que é o número exibido ao Coordenador Geral.

## D-07 — Avaliadores estáticos × dinâmicos; dois estados de diagnóstico

**Problema.** O plano mandava a Fase 0 pré-computar "o conjunto viável aplicando todos os
avaliadores HARD", e a Fase 4 identificar o motivo como "o primeiro filtro que zerou o
conjunto". Mas `SECTOR_SEPARATION` e `NO_TIME_CONFLICT` dependem de onde as outras equipes já
foram alocadas — não são predicados de `(equipe, sala)` e não podem ser pré-computados nem
ordenados numa cadeia estática.

**Decisão.** Os avaliadores passam a ser classificados:

- **ESTÁTICOS** — dependem apenas de `(equipe, sala)`: `MIN_CAPACITY`, `REQUIRE_RESOURCE`,
  `REQUIRE_ACCESSIBILITY`, `ALLOWED_FLOORS`, `ROOM_RESERVED` e a disponibilidade da sala.
  Pré-computados na Fase 0.
- **DINÂMICOS** — dependem do estado parcial da solução: `NO_TIME_CONFLICT`,
  `SECTOR_SEPARATION`. Avaliados no momento da seleção.

O diagnóstico ganha dois estados:

- `INFEASIBLE_FROM_START` — o conjunto estático já era vazio; a equipe nunca teve sala.
- `EXHAUSTED_DURING_CONSTRUCTION` — havia candidatas estáticas, mas todas foram bloqueadas
  dinamicamente durante a construção.

A distinção aparece na tela de exceções (RF-12).

**Alternativa descartada.** Rebaixar `SECTOR_SEPARATION` a SOFT para mantê-la estática.

**Motivo.** A separação de setores é requisito de negócio rígido no roteiro de demonstração
(Jurídico × Comercial); rebaixá-la a penalidade violaria o Artigo III. E a distinção entre os
dois estados é informação genuinamente útil ao Coordenador Geral: no primeiro caso o prédio
não comporta a equipe, no segundo a disputa por espaço a deixou de fora — os encaminhamentos
são completamente diferentes.

## D-08 — Fórmulas dos termos do score local

**Problema.** `proximityBonus`, `specialtyWaste` e `centroideDoSetor` apareciam no plano §4
apenas como nomes. A T-014 exigia "testes unitários com valores calculados à mão", o que era
impossível sem as definições.

**Decisão.**

```
proximityBonus(t, r) ∈ [0, 1]
  = média, sobre os parceiros de proximidade de t JÁ alocados, de:
      1,0  se mesmo andar
      0,5  se |Δandar| = 1
      0    caso contrário
  Sem parceiros alocados ⇒ 0.

specialtyWaste(t, r) ∈ {0, 1}
  = 1 se r.type ∈ {LAB, AUDITORIUM} e t.requiredResources não intersecta os
        recursos característicos do tipo
        (LAB: LAB_BENCH, HIGH_POWER · AUDITORIUM: SOUND_SYSTEM)
  = 0 caso contrário.

centroideDoSetor(t)
  = média dos andares das equipes já alocadas do setor de t.
  Sem equipes alocadas ⇒ o termo inteiro (−10·|Δ|/8) vale 0.
```

**Motivo.** Os três termos são estado-dependentes por natureza — dependem do que já foi
alocado —, o que é aceitável no score local: ele é **ordinal**, usado apenas para ranquear
candidatas dentro de uma decisão. Não confundir com `J`, que é global, normalizado e
comparável entre execuções.

## D-09 — `RunDecision` append-only, sem exceção ao Artigo VII

**Problema.** O Artigo VII proíbe `UPDATE` e `DELETE` em registros de execução; o plano §3
abria exceção para gravar `decision` e `decidedAt`; e a estratégia de testes §8 mandava
assertar que qualquer `UPDATE` falha. Os três não podiam estar certos ao mesmo tempo.

**Decisão.** Os campos `decision` e `decidedAt` saem de `OptimizationRun`. Criada a tabela
`RunDecision` (`runId`, `decision`, `userId`, `justification?`, `createdAt`), append-only como
as demais. A primeira decisão de um run vale; a segunda chamada retorna 409.

**Alternativa descartada.** Manter a exceção documentada no Artigo VII.

**Motivo.** Uma regra de imutabilidade com exceção deixa de ser testável como regra — o teste
"nenhum `UPDATE` é aceito" vira "nenhum `UPDATE` exceto um", que não protege nada. Uma tabela
adicional custa dez linhas de schema e preserva o artigo intacto.

## D-10 — Três métricas de ocupação nomeadas e distintas

**Problema.** "Ocupação" aparecia com três sentidos: `O` na função objetivo, `occupancyRate`
no JSON de exemplo (nunca definida) e "ocupação total do prédio" no RF-18. AC-05 falava em
"ocupação média" sem dizer qual delas.

**Decisão.** Três nomes, três fórmulas, sem sinônimos:

| Nome | Fórmula | Onde é usada |
|---|---|---|
| `O` | Σ pessoas nos slots ocupados ÷ Σ capacidade dos slots ocupados | componente de `J`; AC-05 |
| `buildingOccupancy` | Σ pessoas-slot ÷ (Σ capacidade das salas disponíveis × 2 turnos) | card "ocupação do prédio" (RF-18) |
| `idleSeats` | Σ (capacidade − pessoas) sobre os slots **ocupados** | card "assentos ociosos" (RF-18) |

`occupancyRate` é eliminado do contrato.

**Motivo.** `O` mede o quão bem se usa o espaço que se decidiu usar; `buildingOccupancy` mede
o quanto do prédio está em uso. São perguntas diferentes, e ambas interessam ao Coordenador
Geral — o erro era chamar as duas de "ocupação".

## D-11 — Equipes representam a população que disputa espaço compartilhado

**Problema.** Os 8 setores somavam ~7.000 funcionários, mas as ~85 equipes somavam ~3.000
pessoas e as 110 salas ofereciam ~3.850 assentos. Os cards do RF-18 exibiriam números sem
sentido: o prédio não comporta 7.000 pessoas em salas compartilhadas.

**Decisão.** A especificação passa a declarar que **as equipes representam apenas a população
que disputa espaços compartilhados** (~3.000 pessoas). O `headcount` do setor é contexto
exibido — nunca denominador de qualquer métrica de alocação.

**Alternativa descartada.** Reduzir o `headcount` dos setores à ordem de grandeza das equipes.

**Motivo.** Os ~7.000 funcionários são dado real do enunciado e dão escala ao problema. O erro
não estava no número, estava em tratá-lo como população alocável: a maioria dos funcionários
trabalha em posições fixas e não disputa sala de reunião, treinamento ou laboratório.

## D-12 — `reservedForSectorId` é singular

**Problema.** RF-05 falava em disponibilizar salas para "um conjunto de setores", enquanto
§3.1 definia `reservedForSectorId: string?` e RN-06 confirmava o singular.

**Decisão.** Vence o singular: `reservedForSectorId: string | null`. Uma sala é reservada a
no máximo um setor; `null` significa disponível a todos. RF-05 reescrito.

**Motivo.** O plural exigiria tabela de junção e um avaliador de pertinência a conjunto, sem
nenhum caso de uso no roteiro de demonstração.

## D-13 — `CurrentAllocation` e endpoint de validação

**Problema.** Não existia entidade de alocação vigente. O resultado vivia apenas dentro do
JSON imutável do run, o que deixava indefinidos: RF-17 ("reotimizar a partir do estado
corrente" — que estado?), RF-15 ("revalida em tempo real" — sem rota para isso) e o efeito de
uma sobrescrita sobre o dashboard e a comparação.

**Decisão.**

1. Entidade `CurrentAllocation`: **linha única** apontando para o run aceito.
2. Dashboard (RF-18, RF-19, RF-20) e comparação (RF-21) leem de `CurrentAllocation` **mais**
   as sobrescritas associadas àquele run.
3. RF-17 usa as alocações vigentes como conjunto pinado por padrão.
4. Novo `POST /api/allocations/validate` atende à revalidação em tempo real do RF-15.

**Motivo.** Sem um ponteiro para "o que vale agora", o passo 9 do roteiro de demonstração
(sobrescrever e ver o dashboard refletir) não tem como funcionar.

**Nota sobre o Artigo VII.** `CurrentAllocation` é mutável — é um ponteiro, não um registro
histórico. Isso não fere o Artigo VII: o histórico completo de qual run esteve vigente, e
quando, é reconstruível a partir de `RunDecision`, que é append-only.

## D-14 — `strategy` e `isBaseline`; métricas excluem baseline

**Problema.** `POST /api/optimize/baseline` "persistia run marcado como baseline", mas
`OptimizationRun` não tinha campo para isso. Além disso, RF-25 ("taxa média de alocação")
misturaria os runs de baseline nas métricas do motor, deprimindo os números exibidos.

**Decisão.** `OptimizationRun` ganha `strategy` (`'PORTFOLIO' | 'FIRST_FIT'`) e `isBaseline`
(boolean). `GET /api/metrics` exclui runs com `isBaseline = true`. Verificado por AC-13.

**Motivo.** Um indicador de observabilidade que inclui deliberadamente execuções da heurística
ingênua mede a coisa errada e esconde degradação real do motor.

## D-15 — Pesos são constante versionada, fora da API

**Problema.** Os pesos chegavam no corpo do `POST /api/optimize`, mas o plano §4 afirmava que
"mudar peso muda a versão do motor" — e `ENGINE_VERSION` é constante em código. Além disso,
nada validava que os pesos somam 1; se não somassem, `J` sairia de 0–100 e INV-08 quebraria.

**Decisão.** Os pesos saem do corpo da requisição. Viram constante em `engine/weights.ts`,
versionada junto com `ENGINE_VERSION` e gravada na auditoria a cada execução. O schema Zod de
entrada do motor valida **soma = 1 ± 1e-6**.

**Alternativa descartada.** Manter pesos por requisição e derivar a versão do motor de um hash
dos pesos.

**Motivo.** Pesos variáveis por chamada tornam runs incomparáveis entre si — e comparar runs é
exatamente a função da tela de auditoria e do nível 3 de testes. Se os pesos mudam, é uma
versão nova do motor, e a suíte de baseline precisa medir de novo.

## D-16 — `alternativesEvaluated` conta todas as candidatas pontuadas

**Problema.** INV-05 exigia `alternativesEvaluated ≥ 1` sem dizer se a sala escolhida contava.
No caso do §6 ("1 equipe exigindo `LAB_BENCH`, 2 salas, só uma tem o recurso") existe
exatamente uma candidata — e o Artigo V exigia "as 3 melhores alternativas rejeitadas", sem
prever que possam existir menos de 3.

**Decisão.** `alternativesEvaluated` conta **todas as candidatas pontuadas, inclusive a
escolhida** — logo é sempre ≥ 1. `topAlternatives` tem de **0 a 3** itens.

**Motivo.** É a leitura que torna INV-05 satisfazível em todo cenário válido, inclusive nos
casos exatos pequenos do nível 4, e é a mais informativa para o usuário: "5 candidatas
avaliadas" responde exatamente à pergunta que ele faz ao abrir a justificativa.

## D-17 — Perfil `TEST_PARAMS` e orçamento de tempo da suíte

**Problema.** 200 cenários de invariantes + 7 × 30 metamórficos + 50 de baseline ≈ 460
execuções do motor. Sem um perfil de parâmetros próprio para testes, o `test:unit`
ultrapassaria dez minutos por push.

**Decisão.** Criado o perfil `TEST_PARAMS`: `K = 3` (first-fit, ordenação padrão e uma
perturbada), seed fixa, relógio constante. **Meta: `test:unit` abaixo de 90 s.** Se
ultrapassar, reduz-se o **corpus**, nunca as asserções (Artigo X).

**Motivo.** Suíte lenta é suíte que se deixa de rodar. E a regra de qual variável ceder
precisa estar escrita antes de a pressão aparecer.

## D-18 — Novos critérios de aceitação AC-10 a AC-13

**Problema.** Requisitos funcionais sem critério de aceitação não têm teste e, pelo Artigo
VIII, são opinião. RF-11, RF-17, RF-21 e RF-25 estavam nessa situação — e a pinagem (RF-17)
não tinha sequer uma invariante associada.

**Decisão.** Criados:

- **AC-10** — alocação pinada nunca muda de sala;
- **AC-11** — `summary` não vazio e coerente com `decidingFactor`;
- **AC-12** — a comparação devolve o mesmo conjunto de métricas para os dois runs;
- **AC-13** — as métricas de observabilidade excluem runs de baseline.

A tabela de rastreabilidade de `03-test-strategy.md` §9 foi atualizada.

**Consequência sobre o corte de escopo.** AC-10 exige que a **pinagem no motor** exista. Ela
foi movida para a Fase 1 e retirada da lista de cortes. O que permanece cortável é apenas a
**interface** de pinagem (T-051).

## D-19 — Dimensões padronizadas

**Problema.** O prédio tinha tamanho diferente em cada documento: o Artigo IX dizia "87
equipes e 108 salas", o plano §8 dizia ~110 salas / ~85 equipes, e AC-06 usava 100 equipes /
120 salas.

**Decisão.** Dois números, cada um com seu propósito:

- **Seed / demonstração:** 110 salas, 85 equipes, 8 setores, 12 restrições.
- **Benchmark de desempenho (AC-06):** 120 salas, 100 equipes.

Os números específicos saem do Artigo IX, que passa a enunciar o princípio sem depender de uma
instância.

**Motivo.** Uma constituição não deve citar dimensões de um dataset — quando o dataset muda, o
artigo fica errado sem que ninguém perceba.

## D-20 — Tipos de `hardViolations`, `status` e `EngineParams`

**Problema.** `hardViolations` aparecia como `Int` no Prisma, como array em `AllocationResult`
e como número em `metrics`. `status: PARTIAL` nunca foi definido. E `maxIterations`,
`strategy` e `now` estavam em `EngineParams`, mas fora do contrato documentado da API.

**Decisão.**

- `AllocationResult.hardViolations: HardViolation[]` — sempre `[]` (Artigo III);
- `OptimizationRun.hardViolationCount: Int` — a contagem persistida;
- `metrics.hardViolations` usa a contagem;
- `status`: `SUCCESS` = todas as equipes alocadas · `PARTIAL` = há não alocadas ·
  `FAILED` = exceção durante a execução;
- `maxIterations`, `strategy`, `now`, `clock` e `K` passam a constar do contrato documentado
  de `EngineParams`.

**Nota.** Os runs sobre o seed serão `PARTIAL`, porque a Equipe Delta (92 pessoas) não cabe em
nenhuma sala. **Isso está correto e é intencional** (Artigo IV): `PARTIAL` é o estado honesto
de uma solução com exceções bem diagnosticadas.

## D-21 — Portão único para T-001 e T-002

**Problema.** A definição de pronto do CLAUDE.md exige, em todo item do backlog, "testes da
tarefa escritos e passando" e `npm run test:unit` verde. A T-001 (criar o projeto) não tem
como cumprir nenhum dos dois: os scripts só existem a partir da T-002.

**Decisão.** T-001 e T-002 compartilham um **único portão de conclusão**. O CLAUDE.md passa a
registrar que os itens 2 e 3 da definição de pronto não se aplicam a tarefas de andaime.

**Motivo.** Uma definição de pronto que a primeira tarefa do backlog já não consegue cumprir
ensina a equipe a ignorá-la.

## D-22 — Regra de dominância na seleção do vencedor do portfólio

**Problema.** D-03 afirmava que AC-05 passava a valer "por construção", mas isso só era
verdade para `J`. O portfólio devolvia o `argmax J`, e `J` é uma soma ponderada: com peso 0,40
em `A`, alocar uma equipe a menos entre 85 custa apenas 0,47 ponto, facilmente compensado por
ganho em `O`, `P` ou `C`. O motor podia, legitimamente, escolher uma solução com `J` maior que
deixasse **mais equipes sem sala** que a heurística ingênua que ele substitui.

**Decisão.** A seleção do vencedor passa a ser restrita por uma regra de dominância:

```
elegíveis = { c ∈ candidatas : teamsAllocated(c) >= teamsAllocated(first-fit) }
vencedor  = argmax_{c ∈ elegíveis} J(c)          // empate: menor k
```

O first-fit satisfaz a condição trivialmente, logo o conjunto elegível nunca é vazio. Se
nenhuma outra candidata qualificar, o first-fit vence e o resultado registra
`selectionNote: 'DOMINANCE_GUARD_ACTIVE'`.

**Alternativa descartada.** Desempate lexicográfico — ordenar as candidatas primeiro por
`teamsAllocated` e só depois por `J`.

**Motivo.** O lexicográfico trocaria a função objetivo: `J` deixaria de decidir e viraria
critério de segunda ordem, o que na prática significa aceitar qualquer perda de ocupação,
proximidade e compacidade em troca de **uma única** equipe alocada a mais. A regra de
dominância preserva `J` como objetivo único — ela atua apenas na seleção, filtrando o conjunto
elegível, e dentro dele o melhor `J` continua vencendo. Evita-se trocar ocupação por alocação
marginal, mantendo a garantia de não regressão.

**Consequências.**

- AC-05 volta a ser regra rígida de 100% em **duas** métricas: `J` e `teamsAllocated`. Apenas
  `O` permanece estatístico — entre as elegíveis, o maior `J` ainda pode ter `O` menor.
- Criada **INV-11**: o vencedor nunca aloca menos equipes que o candidato first-fit do mesmo
  portfólio. É invariante, não teste comparativo — olha para dentro de uma única execução.
- A frequência de `DOMINANCE_GUARD_ACTIVE` é publicada no log do CI: se a trava disparar com
  frequência, a diversificação do portfólio não está agregando valor.
- A garantia é **interna a um portfólio**. Ela não torna o motor monotônico entre entradas
  diferentes, e por isso MR-01, MR-04 e MR-05 continuam estatísticas (D-04).
- Justificativa de negócio registrada no Artigo IX: um sistema que substitui um processo
  humano não pode, em nenhum cenário, deixar mais equipes sem sala do que o processo que ele
  substitui. Otimalidade é aspiração; não regredir é obrigação.

## D-23 — `/salas` somente-leitura; `/equipes` e `/restricoes` editáveis no essencial

**Problema.** A Fase 4 com 2,5 dias consumiu a folga do Dia 7, deixando o fechamento sem
reserva para atraso. Era preciso devolver meia diária cortando escopo de interface — mas sem
tocar em nada que o roteiro de demonstração exija.

**Decisão.**

- **`/salas` vira listagem somente-leitura** sobre os dados de seed, com filtros por andar,
  tipo e recursos. O CRUD completo de salas sai do escopo e vai para "trabalho futuro" no
  README.
- **`/equipes` e `/restricoes` permanecem editáveis**, mas só nos campos que a demonstração
  usa: edição do `size` de uma equipe e toggle de ativação de restrição vêm **antes** de
  qualquer formulário completo.

**Alternativa descartada.** Cortar `/equipes` e `/restricoes` inteiros, tratando-os como CRUD
acessório.

**Motivo.** Os dois estão no caminho crítico da demonstração: o passo 2 do roteiro exige que
um Coordenador de Setor altere a Equipe "Desenvolvimento A" de 38 para 42 pessoas, e o passo 3
exige cadastrar `TEAM_PROXIMITY` e `SECTOR_SEPARATION`. Sem eles não há o que demonstrar. O
cadastro de salas, em contrapartida, não aparece em nenhum passo — o prédio já existe no seed,
que é exatamente o que se espera de um inventário físico.

**Consequência.** Meia diária devolvida ao Dia 7 como folga.

## D-24 — `noUncheckedIndexedAccess` ligado desde o andaime

**Problema.** `strict: true` não protege contra acesso a índice fora de faixa: em TypeScript
estrito, `slots[i]` continua tipado como `Slot`, e não `Slot | undefined`. O motor indexa
slots, candidatas, andares e listas de alternativas de forma intensiva — é o padrão de acesso
dominante em `greedy.ts`, `portfolio.ts` e `scoring.ts`. Sem a flag, um índice fora de faixa
não aparece na compilação: aparece em runtime, como `undefined` propagado silenciosamente
para dentro de um score ou de uma explicação, e o resultado é uma alocação errada que passa no
schema Zod porque tem a forma certa.

**Decisão.** Ligar `noUncheckedIndexedAccess` em `tsconfig.json`, junto com `strict: true`.
Todo acesso indexado passa a render `T | undefined` e exige tratamento explícito.

**Alternativa descartada.** Ligar depois, quando o motor estivesse pronto e o custo fosse
mensurável.

**Motivo do momento.** `src/engine/` está vazio. Ligar a flag agora custa zero: não há um
único acesso indexado no repositório. Ligá-la depois significaria revisar cada indexação de um
motor pronto sob pressão de prazo — e, na prática, significaria não ligar, ou ligar
"resolvendo" cada erro com `!`, que é o pior dos dois mundos: o custo da migração sem o
benefício da verificação.

**Como aplicar.** Trate o `undefined` explicitamente — `if (!slot) continue`, desestruturação
com valor padrão, ou uma função auxiliar que lança com mensagem útil. **O operador `!` é
proibido para silenciar esta flag:** ele reintroduz exatamente o risco que a flag existe para
eliminar. Se um índice é comprovadamente válido, isso deve estar expresso em código que o
compilador entenda, não em uma asserção que ele é obrigado a acreditar.

**Consequência.** Some-se ao Artigo I: o motor é puro *e* não confia em índices. As duas
regras servem ao mesmo fim — tornar o comportamento do motor derivável do código, sem precisar
executá-lo para descobrir o que acontece.

## D-25 — Imutabilidade por trigger no banco, não por convenção da camada de dados

**Problema.** O Artigo VII exige que `OptimizationRun`, `RunDecision` e `Override` sejam
append-only, mas o Prisma **expõe `update` e `delete` em todo model**. O plano §3 dizia que
"a camada de dados expõe apenas `create` e `findMany` para essas tabelas" — o que é uma
convenção, não uma garantia. Basta um `prisma.optimizationRun.update(...)` distraído, um
script de correção rodado na véspera da demonstração, ou uma edição no Prisma Studio, e a
trilha de auditoria é alterada sem deixar rastro. Um sistema cujo argumento central é "confie
na recomendação porque tudo é auditável" não pode apoiar essa auditoria em disciplina de
quem escreve o código.

**Decisão.** Triggers `BEFORE UPDATE` e `BEFORE DELETE` no próprio SQLite, criados na
migração inicial, que abortam a operação com `RAISE(ABORT, ...)`:

```sql
CREATE TRIGGER "OptimizationRun_sem_update"
BEFORE UPDATE ON "OptimizationRun"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: OptimizationRun e append-only; UPDATE proibido.');
END;
```

`CurrentAllocation` fica deliberadamente **de fora**: é ponteiro para o run vigente, não
registro histórico, e precisa ser atualizável (D-13).

**Alternativa descartada.** Prisma Client Extensions (`$extends`) interceptando `update` e
`delete` nesses models e lançando erro.

**Motivo.** A extensão é contornável por **qualquer caminho que não passe pelo client**:
`$executeRaw`, Prisma Studio, um segundo `PrismaClient` instanciado sem a extensão, ou o
binário `sqlite3` aberto direto no arquivo. Ela dá erro mais legível, mas protege exatamente
nos cenários em que ninguém estava tentando burlar nada — e falha nos cenários em que a
proteção importa. O trigger inverte isso: quem recusa é o banco, então a regra vale para todo
acesso, incluindo acesso direto ao arquivo `.db`.

**Consequências.**

- A proteção **sobrevive a acesso direto ao arquivo `.db`**. Isso é o que torna a auditoria
  demonstrável: não é preciso confiar na aplicação para confiar no registro.
- O erro que chega ao desenvolvedor é opaco. O Prisma agrupa os subtipos de constraint do
  SQLite e reporta `SQLITE_CONSTRAINT_TRIGGER` como "Foreign key constraint violated". Por
  isso `tests/api/immutability.test.ts` não asserta mensagem no caminho do client: asserta que
  a operação **rejeita e o dado permanece intacto**, e verifica a mensagem do trigger apenas
  no caminho de SQL cru, onde ela chega limpa. O estado do banco é o oráculo confiável; a
  mensagem de erro, não.
- **Ponto cego assumido:** o trigger vive na migração, não no `schema.prisma`. Se alguém
  regenerar as migrações a partir do schema, os triggers desaparecem silenciosamente e nada
  no schema denuncia a ausência. Endereçado por um teste que consulta `sqlite_master` e falha
  se qualquer um dos seis triggers sumir, e por um aviso em CLAUDE.md.

## D-26 — A regra do Artigo I cobre o client gerado em `src/generated`

**Problema.** A regra de lint da T-003 bloqueava `@prisma/client`, mas o Prisma 7 gera o
client como **código-fonte TypeScript dentro de `src/`**, em `src/generated/prisma/`. O
caminho `import type { Room } from "@/generated/prisma/client"` não batia em nenhum padrão —
e é justamente o mais tentador de todos: parece um import local qualquer, o tipo tem
exatamente o nome que o motor quer, e não há pacote externo envolvido para levantar suspeita.

**Decisão.** Acrescentar `@/generated`, `@/generated/*`, `**/generated` e `**/generated/*`
aos padrões proibidos em `src/engine/**`, e `@prisma/*` para cobrir os adaptadores de driver.

**Motivo.** Isto não é ajuste de compatibilidade: é o fechamento de uma brecha real que a
T-003 deixou aberta. Reaproveitar `Room` gerado pelo Prisma acoplaria o motor ao schema do
banco — uma coluna renomeada em uma migração passaria a quebrar o motor, e o motor deixaria
de ser função pura dos seus próprios tipos. O domínio é definido em `engine/types.ts`; a
conversão acontece na fronteira, em `lib/mappers.ts` (T-030).

**Verificação.** Provado com arquivo descartável em `src/engine/`: dois erros de lint, um
pelo alias e um pelo caminho relativo, ambos em `import type`.

## D-27 — `NOT_MET`: a restrição flexível sacrificada tem onde ser registrada

**Problema.** O `status` de `ConstraintCheck` admitia apenas `PASS` e `NOT_APPLICABLE`.
Recusar um estado de "violada" está certo para restrições **rígidas** — Artigo III: uma
alocação que viola `HARD` não pode ser produzida, então não tem justificativa a dar.

Mas restrições **flexíveis** podem não ser atendidas e a alocação acontece assim mesmo. É o
caso normal, não a exceção: `softViolations` existe no contrato exatamente por isso. Com o
enum anterior, uma `TEAM_PROXIMITY` quebrada só tinha dois destinos, ambos falsos:

1. virar `NOT_APPLICABLE`, afirmando que a restrição não incidia — mentira;
2. sumir da lista de checks — pior ainda, porque o Coordenador Geral lê "todas as
   restrições atendidas" numa alocação que quebrou justamente o que o setor pediu.

Os dois violam o Artigo V. E é o tipo específico de silêncio que a explicabilidade existe
para impedir: a justificativa informava o que se ganhou e omitia o que se sacrificou.

**Decisão.**

- `status` passa a ser `PASS | NOT_MET | NOT_APPLICABLE`.
- `ConstraintCheck` ganha o campo `severity` — sem ele o schema não teria como validar a
  regra abaixo, porque `constraint` sozinho não diz a severidade (`ALLOWED_FLOORS` é HARD ou
  SOFT conforme a configuração).
- `superRefine` no Zod: **`NOT_MET` só é aceito com `severity: "SOFT"`**. `NOT_MET` em
  restrição `HARD` é impossível por schema, então o Artigo III permanece intacto.
- **RF-11**: quando houver restrição flexível `NOT_MET`, a frase-resumo precisa mencioná-la.
  Refletido em AC-11.
- **INV-12**: consistência entre os checks `NOT_MET` e a contagem de `softViolations`.

**Alternativa descartada.** Manter os dois estados e registrar as violações flexíveis apenas
no agregado `softViolations` do resultado.

**Motivo.** O agregado responde "quantas restrições flexíveis foram sacrificadas no total",
que é uma pergunta de dashboard. A pergunta da explicabilidade é outra: "o que **esta**
alocação sacrificou, e por quê". Um número global não permite ao Coordenador Geral avaliar
uma recomendação específica — que é o que o Artigo VI pressupõe quando diz que a decisão
final é humana.

**Consequência.** O schema passa a tornar **impossível** uma alocação afirmar conformidade
que não tem: ou a restrição está `PASS`, ou está `NOT_MET` e a frase-resumo a cita, ou está
`NOT_APPLICABLE` e o teste de consistência cobra a coerência com `softViolations`. É essa a
resposta à pergunta "como vocês sabem que a explicabilidade é honesta?" — a garantia é
estrutural, não editorial.

**Nota sobre INV-12.** É consistência **de conjunto**, não de contagem. Uma
`TEAM_PROXIMITY(A, B)` não atendida é uma violação só, mas aparece como `NOT_MET` nas
justificativas das duas equipes: somar os checks daria 2. A recíproca também tem ressalva —
uma proximidade entre duas equipes ambas não alocadas é violada sem ter justificativa onde
constar.

## D-28 — Exigência de recurso e de acessibilidade nascem da equipe, não da linha

**Problema.** `requireResource` e `requireAccessibility` só agiam quando existia uma
linha de `Constraint` apontando para aquela equipe. O seed tinha duas linhas — e **45
equipes com `requiredResources` preenchido**. Resultado medido: 43 equipes tinham a
exigência ignorada, e o Contencioso Estratégico foi alocado numa sala sem nenhum dos dois
recursos que ele exige.

O efeito colateral era pior que o direto: como o Contencioso não caía no andar 6, a
separação de setores nunca era testada e o cenário `BLOCKED_BY_SECTOR_SEPARATION` morria
em silêncio — um caminho de código sem evidência, que é justamente o que o seed da T-005
existia para impedir.

**Decisão.** As duas passam a ser **HARD implícitas e sempre ativas**, derivadas dos campos
do domínio (`team.requiredResources`, `team.requiresAccessibility`), como
`MIN_CAPACITY` e `NO_TIME_CONFLICT`. A linha de `Constraint` correspondente
passa a ser um **desligamento explícito** da exigência (RF-04), não a origem dela:
`active: false` dispensa a equipe, `active: true` é redundante. A regra fica
concentrada em `effectiveConstraints(team, constraints)`.

**Alternativa descartada.** Manter a leitura opt-in e criar uma linha de restrição por
equipe no seed.

**Motivo.** Sob a leitura opt-in, um campo de domínio da `Team` não tem efeito nenhum
até alguém lembrar de cadastrar uma linha. **Um campo que não age é pior que um campo
ausente, porque aparenta proteção** — a tela mostra “exige acessibilidade” e o motor aloca
numa sala sem rampa. Acessibilidade como opt-in é indefensável. Além disso, a alternativa
exigiria cerca de 45 linhas de restrição contra as 12 que o plano §8 especifica.

**Consequências.**

- A taxa de alocação sobre o seed caiu de 89,4% para 84,7%. O número anterior estava
  inflado por exigências que ninguém verificava — exatamente o que o Artigo IV proíbe.
- **INV-13** criada: nenhuma alocação põe equipe em sala sem seus `requiredResources`, e
  nenhuma equipe com `requiresAccessibility` em sala não acessível — derivado dos
  CAMPOS, não das linhas. É a invariante que teria pego o defeito no dia em que ele nasceu.
- `ROOM_RESERVED` tem a mesma forma latente: `room.reservedForSectorId` só age
  porque existe a linha `c-03` no seed. Fica registrado como risco conhecido; esta
  emenda não decide sobre ele.

## D-29 — Observação empírica: a heurística ingênua é competitiva neste seed

Não é decisão de arquitetura, é **medição registrada**. Fica aqui porque a demonstração vai
precisar dela, e porque um número inconveniente escondido vale menos que um número
inconveniente explicado.

**O que foi medido.** Sobre os dados de seed, com `K = 5`:

| k | Ordenação | Alocadas | J | P | S | Emite `BLOCKED_BY_SECTOR_SEPARATION`? |
|---|---|---|---|---|---|---|
| **0** | **first-fit (ordem de id)** | **72** | **72,14** | 0,333 | 0,400 | não |
| 1 | padrão da Fase 1 | 72 | 63,60 | 0,000 | 0,000 | sim |
| 2 | perturbada | 72 | 63,52 | 0,000 | 0,000 | sim |
| 3 | perturbada | 71 | 62,86 | 0,000 | 0,000 | sim |
| 4 | perturbada | 72 | 63,15 | 0,000 | 0,000 | sim |

Sobre 50 cenários gerados, o quadro é menos extremo: o first-fit vence em **33/50**, o delta
médio de `J` do portfólio sobre ele é **+1,57 ponto**, e a trava de dominância dispara em 3.

**Por que o first-fit vence aqui.** A diferença está quase toda em `P` e `S`, não em `A`. As
cinco construções alocam praticamente as mesmas 72 equipes; o que separa é a satisfação das
restrições flexíveis. A ordenação da Fase 1 põe as equipes de prioridade 1 primeiro e, ao
fazê-lo, espalha os pares de proximidade pelo prédio. O first-fit, por percorrer os ids em
sequência, mantém por acaso os pares próximos — e ganha os pontos de `P` e `S` que a
heurística “inteligente” perde.

**Tentativa de correção, medida e mantida.** Foi implementado o agrupamento de proximidade
na ordenação: equipes ligadas por `TEAM_PROXIMITY` passam a ficar consecutivas na fila, para
que `proximityBonus` — que só age com a parceira já alocada — pudesse ser exercido.
Verificou-se que o agrupamento **funciona mecanicamente** (os pares saem nas posições 8/9,
12/13 e 45/46 da fila) e **não melhora o resultado**: `P` caiu de 0,333 para 0,000 e o `J`
das construções ordenadas caiu de ~71 para ~63.

A causa é de escala, não de ordem: `PROXIMITY` vale no máximo 20 pontos no score local,
contra até 100 de `FIT`. Uma sala no andar da parceira com encaixe pior perde para uma sala
apertada em outro andar. Reagrupar a fila deu ao motor a *oportunidade* de aproveitar a
proximidade; o peso do termo não deixou que ele a aproveitasse — e o rearranjo da fila
custou os outros acertos que a ordem anterior tinha por acaso.

**O que NÃO foi feito, e por quê.** Não se aumentou o peso de `PROXIMITY` nem se mexeu na
função objetivo para fazer o portfólio ganhar. Mudar `J` para produzir o resultado desejado
é maquiar o indicador: `J` é o que define o que “melhor” significa, e ajustá-lo depois de
ver o placar inverte a ordem das coisas. Mudar os pesos também mudaria `ENGINE_VERSION`
(D-15) e invalidaria toda comparação anterior.

**Consequências assumidas.**

- O portfólio **não é** um otimizador que supera a alocação manual neste seed. Ele é a
  **garantia de não regressão** (D-22): o resultado entregue nunca é pior que o first-fit,
  em `J` nem em equipes alocadas. Esse é o valor que ele entrega hoje, e é um valor real.
- `BLOCKED_BY_SECTOR_SEPARATION` é produzido por 4 das 5 construções, mas **não pela
  vencedora**. O código está correto e coberto por teste determinístico em
  `tests/engine/diagnose.test.ts`; o roteiro de demonstração não vai exibi-lo. **O README
  precisa dizer exatamente isso** — que o motivo está comprovado por teste e não pela
  execução do seed.
- O caminho para o portfólio passar a vencer é o score local enxergar `P` e `S` de forma
  global, e não a ordenação. Fica registrado como trabalho futuro, fora do prazo desta
  semana.

---

## Decisões pendentes

Nenhuma. As divergências levantadas na revisão de consistência de 2026-08-28 estão todas
resolvidas por uma das entradas acima.

**As especificações estão congeladas desde 2026-08-28.** A partir daqui, nenhuma mudança de
spec ocorre sem emenda formal: uma entrada nova aqui (D-24 em diante) **e**, quando tocar a
constituição, uma linha no Registro de emendas de `00-constitution.md`. Divergência
encontrada durante a implementação não se resolve no código — volta para cá.
