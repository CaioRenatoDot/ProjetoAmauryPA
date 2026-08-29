# Estratégia de Testes e Qualidade — SIGEC

Versão: 1.1 · Contexto: ISTQB CT-AI · Governado por `00-constitution.md` (Artigos VIII–X) ·
Decisões em `05-decisoes-arquiteturais.md`

---

## 1. O problema do oráculo

Para 85 equipes, 110 salas (210 slots) e 12 restrições, o espaço de soluções é grande demais
para que conheçamos a alocação ótima. Não existe saída esperada a ser comparada. A consequência
metodológica é direta: **não podemos testar o motor comparando com a resposta certa,
porque não a temos**.

A resposta é testar em quatro níveis, do mais forte ao mais fraco:

| Nível | O que verifica | Precisa de oráculo? |
|---|---|---|
| **1. Invariantes** | propriedades que toda saída válida obedece, sempre | não |
| **2. Relações metamórficas** | como a saída deve mudar quando a entrada muda de forma conhecida | não |
| **3. Oráculo pseudo-humano** | comparação com uma referência mais fraca (baseline *first-fit*) | parcial |
| **4. Casos pequenos exatos** | cenários com ≤ 5 equipes onde o ótimo é verificável à mão | sim |

Os níveis 1 e 2 formam a suíte principal. O nível 3 detecta regressões de qualidade entre
versões. O nível 4 serve de âncora e documentação executável.

## 2. Pirâmide de testes

```
        e2e (Playwright)  ── 1 teste: fluxo completo da demonstração
     integração (Vitest)  ── ~12 testes: rotas de API, persistência, imutabilidade
  metamórficos + invariantes (Vitest + fast-check) ── suíte principal do motor
        unitários (Vitest) ── avaliadores de restrição, scoring, PRNG, diagnóstico
```

## 3. Nível 1 — Invariantes

Verificadas sobre 200 cenários gerados por `fast-check` (`tests/engine/invariants.test.ts`),
mais os cenários de seed. Um gerador `arbitraryScenario()` produz salas, equipes e
restrições aleatórias dentro de faixas realistas.

| ID | Invariante | Critério |
|---|---|---|
| INV-01 | Para todo slot ocupado: `team.size ≤ room.capacity` | AC-01 |
| INV-02 | `result.hardViolations` é sempre vazio | AC-02 |
| INV-03 | Toda equipe aparece exatamente uma vez, em `allocations` **ou** em `unallocated` — nunca nas duas, nunca em nenhuma | AC-04 |
| INV-04 | Nenhuma sala indisponível ou reservada a outro setor aparece em `allocations` | RN-05, RN-06 |
| INV-05 | Toda alocação valida contra o schema Zod de `Explanation`, com `alternativesEvaluated ≥ 1` e `topAlternatives` entre 0 e 3 itens | AC-03 |
| INV-06 | Todo item de `unallocated` tem `state` e `reasonCode` de enums válidos, **coerentes entre si**, e `suggestion` não vazia | AC-04 |
| INV-07 | Todo slot `(sala, turno)` tem no máximo uma equipe; uma equipe `FULL_DAY` ocupa os dois slots da sala e nenhuma outra equipe os divide | RN-02, RN-03 |
| INV-08 | `0 ≤ score ≤ 100` e cada métrica componente ∈ [0, 1] — inclusive `O`, garantido pelo denominador por slot | RF-08 |
| INV-09 | Toda alocação pinada aparece em `allocations` com exatamente a sala pinada | AC-10 |
| INV-10 | Toda alocação tem `summary` não vazio, `decidingFactor` de enum válido, e o fator citado é o de maior diferença absoluta entre a escolhida e a segunda colocada | AC-11 |
| INV-11 | O vencedor do portfólio nunca aloca menos equipes que o candidato first-fit **do mesmo portfólio** | AC-05 |
| INV-12 | Nenhum check `NOT_MET` incide sobre restrição `HARD`; toda restrição SOFT marcada `NOT_MET` está contada em `softViolations`; e toda restrição contada em `softViolations` que envolva ao menos uma equipe alocada aparece como `NOT_MET` na justificativa dessa equipe | AC-03, D-27 |
| INV-13 | Nenhuma alocação coloca equipe em sala sem todos os seus `requiredResources`, e nenhuma equipe com `requiresAccessibility` em sala não acessível — derivado dos CAMPOS da equipe, não das linhas de `Constraint` | D-28 |

INV-12 é uma consistência **de conjunto**, não de contagem. Igualdade simples não
funcionaria: uma `TEAM_PROXIMITY(A, B)` não atendida é **uma** violação, mas aparece como
`NOT_MET` na justificativa das duas equipes — somar os checks daria 2. A cláusula final tem a
ressalva "que envolva ao menos uma equipe alocada" porque uma proximidade entre duas equipes
ambas não alocadas é violada sem ter justificativa onde constar.

INV-11 é invariante, não teste comparativo: ela olha para dentro de uma única execução — o
vencedor contra a construção `k = 0` daquela mesma execução — e por isso vale em 100% dos
cenários, garantida pela regra de dominância (D-22). Não confundir com o nível 3, que compara
duas execuções distintas.

INV-01 deixa de ser violável pela construção do motor, já que um slot recebe uma única equipe
(D-01). Ela permanece na suíte porque a **sobrescrita manual** (RF-15) é capaz de produzir uma
alocação acima da capacidade, e porque uma futura mudança no modelo de slot precisa quebrar um
teste, não passar despercebida.

## 4. Nível 2 — Relações metamórficas

Arquivo `tests/engine/metamorphic.test.ts`. Cada relação executa o motor sobre um cenário
base `S`, aplica uma transformação `T`, executa de novo com **a mesma seed** e compara.

### Corpus fixo e assertivas estatísticas

MR-01, MR-04, MR-05 e a segunda cláusula de MR-06 dependem de **monotonicidade**, propriedade
que uma heurística gulosa não tem: acrescentar uma sala muda a trajetória da construção e pode
reduzir a contagem final. Escritas como desigualdades estritas, elas falhariam por construção
— e o Artigo X proíbe afrouxar a asserção depois do fato. Por isso são assertivas
**estatísticas** sobre um corpus fixo (D-04):

- **corpus fixo de 30 cenários** — `fast-check` com seed fixa e `numRuns` fixo, de modo que o
  conjunto de cenários seja **idêntico a cada execução**; sem isso a taxa de conformidade
  oscilaria entre builds e não serviria de indicador;
- a relação vale em **≥ 90%** dos cenários;
- nas falhas, o desvio nunca excede **ε = 1 equipe** (MR-01, MR-04, MR-05, MR-06) ou
  **ε = 1,0 ponto de `J`**;
- a **taxa de conformidade é impressa no log do CI** como indicador de qualidade e registrada
  no README.

Aumentar ε ou baixar o limiar de 90% exige justificativa no PR — é sinal de degradação do
motor, não de teste chato.

MR-03 e MR-07 **permanecem estritas**: são propriedades do motor, não da heurística, e falha
nelas é bug.

### MR-01 — Adição de recurso não reduz alocação
`T`: adicionar uma sala nova, sem alterar nada mais.
**Esperado (estatístico):** `teamsAllocated(T(S)) ≥ teamsAllocated(S)` em ≥ 90% do corpus;
desvio ≤ 1 equipe nos demais.
*Racional:* aumentar a oferta não deveria diminuir a demanda atendida. Quando diminui, é
porque a sala nova desviou a trajetória gulosa — efeito real e mensurável da heurística.
*Corresponde ao Teste 2 do enunciado.*

### MR-02 — Relaxamento de restrição não piora a solução
`T`: desativar uma restrição `SOFT` ou `HARD` ativa.
**Esperado (estatístico):** `teamsAllocated(T(S)) ≥ teamsAllocated(S)` e `O(T(S)) ≥ O(S)`,
com o limiar e a tolerância do corpus fixo.
*Racional:* remover restrição só amplia o espaço de soluções.
**A comparação de `J` foi removida desta relação** (D-05): desativar uma restrição SOFT muda o
denominador de `S` — e, no caso de `TEAM_PROXIMITY`, o de `P` —, de modo que `J(T(S))` e
`J(S)` são valores de **funções objetivo diferentes**. Com 3 SOFT ativas e 2 atendidas,
remover uma atendida derruba `J` em 1,67 ponto por definição, sem nenhum comportamento
heurístico envolvido. `teamsAllocated` e `O` são grandezas físicas — equipes e assentos — e
não mudam de definição quando uma restrição sai do conjunto.
*Corresponde ao Teste 3 do enunciado.*

### MR-03 — Invariância a rótulos e permutação
`T`: renomear todas as equipes e salas (sufixo aleatório) e embaralhar a ordem dos arrays
de entrada, preservando ids e atributos numéricos.
**Esperado:** `J(T(S)) === J(S)` exatamente, e o multiconjunto de pares
`(tamanho da equipe, capacidade da sala)` é idêntico.
*Racional:* nomes não são informação de decisão. Falha aqui revela dependência acidental de
ordem de entrada — um dos bugs mais comuns em heurísticas gulosas. **Relação estrita:** o
desempate por `id` ascendente (Artigo II) torna o motor imune a permutação, e falha aqui é
bug, não característica da heurística.
*Corresponde ao Teste 4 do enunciado.*

### MR-04 — Escala de capacidade é monotônica
`T`: multiplicar a capacidade de todas as salas por `k ≥ 1` (arredondando para baixo).
**Esperado (estatístico):** `teamsAllocated(T(S)) ≥ teamsAllocated(S)`, com o limiar e a
tolerância do corpus fixo.

### MR-05 — Remoção de equipe não prejudica as demais
`T`: remover uma equipe alocada.
**Esperado (estatístico):** as equipes restantes que estavam alocadas continuam alocadas e
`teamsAllocated(T(S)) ≥ teamsAllocated(S) − 1`, com o limiar e a tolerância do corpus fixo.
*Nota:* esta é a relação mais exigente da suíte — pede **estabilidade da solução**, que um
guloso não garante. É também a que melhor mede o quanto a heurística é sensível à trajetória.

### MR-06 — Equipe impossível é sempre reportada
`T`: adicionar uma equipe cujo tamanho excede a maior capacidade do prédio.
**Esperado (estrito):** ela aparece em `unallocated` com `state ===
"INFEASIBLE_FROM_START"` e `reasonCode === "NO_ROOM_WITH_SUFFICIENT_CAPACITY"` — em 100% dos
cenários, porque isso decorre de um filtro estático e não depende da trajetória.
**Esperado (estatístico):** as métricas das demais equipes não mudam, com o limiar e a
tolerância do corpus fixo — a equipe nova ocupa uma posição na ordenação e pode deslocar
decisões seguintes.
*Corresponde ao cenário da Equipe Delta (§11 do enunciado).*

### MR-07 — Determinismo sob repetição
`T`: nenhuma (identidade), 10 execuções.
**Esperado (estrito):** hash SHA-256 do resultado idêntico nas 10, e `budgetExceeded === false`
em todas — sob o relógio constante de `TEST_PARAMS` o orçamento nunca dispara.
*Verifica AC-07 e sustenta todas as demais relações.*

> Toda relação metamórfica roda sobre o mesmo corpus fixo de 30 cenários. Falhas reportam o
> cenário minimizado por `fast-check`, o que dá um caso reproduzível para depuração. Nas
> relações estatísticas, o relatório inclui a lista dos cenários não conformes e o desvio de
> cada um — não apenas a taxa agregada.

## 5. Nível 3 — Comparação com baseline

`tests/engine/baseline-comparison.test.ts`, 50 cenários:

- **`J(portfólio) ≥ J(first-fit)` e `teamsAllocated(portfólio) ≥ teamsAllocated(first-fit)`
  em 100% dos cenários (regra rígida, AC-05).** Ambas são garantidas **por construção**: o
  first-fit é a construção `k = 0`, e a regra de dominância (D-22) restringe a seleção às
  candidatas que não regridem em equipes alocadas. Falha aqui não é degradação de qualidade —
  é bug na seleção do vencedor, e por isso a regra é rígida.
- `O` da otimizada ≥ à do first-fit em ≥ 90% dos cenários. **Esta não é garantida por
  construção**: entre as candidatas elegíveis, o motor maximiza `J`, e uma solução com `J`
  maior pode ter `O` menor, compensando em `P`, `S` ou `C`.
- Registro do delta médio de `J`, da distribuição de `winningStart` (qual das `K` construções
  venceu) e da **frequência de `DOMINANCE_GUARD_ACTIVE`**, impressos no log do CI como
  indicadores de qualidade. Se o first-fit passar a vencer com frequência, ou se a trava de
  dominância disparar com frequência, o portfólio não está agregando nada — e isso precisa
  aparecer antes de alguém perguntar.

Esta é a resposta direta à pergunta 4 da demonstração ("como sabemos que uma nova versão
não piorou a solução?"): o CI mede a solução otimizada contra uma referência estável a
cada push.

## 6. Nível 4 — Casos exatos pequenos

`tests/engine/known-optimal.test.ts` — cenários montados à mão com solução ótima
verificável:

- 2 equipes (12 e 40) e 2 salas (15 e 45): a única atribuição sem desperdício é 12→15 e
  40→45;
- 1 equipe de 30, 3 salas de capacidades 30, 50 e 80: deve escolher a de 30;
- 1 equipe exigindo `LAB_BENCH`, 2 salas onde só uma tem o recurso;
- 2 equipes `MORNING` e `AFTERNOON` e 1 sala: ambas na mesma sala, em slots distintos (RN-02);
- 2 equipes `MORNING` e 1 sala com capacidade folgada para as duas somadas: **uma alocada,
  outra em `unallocated`** — o slot é exclusivo, capacidade sobrando não permite dividir (D-01);
- 2 equipes `FULL_DAY` e 1 sala: uma alocada, outra em `unallocated` com
  `state = EXHAUSTED_DURING_CONSTRUCTION` e motivo `ALL_CANDIDATES_OCCUPIED_IN_SHIFT`;
- 1 equipe exigindo `LAB_BENCH` com **exatamente uma** sala compatível: alocada com
  `alternativesEvaluated === 1` e `topAlternatives === []` (D-16).

## 7. Testes de desempenho

`tests/engine/performance.test.ts` — cenário fixo de 100 equipes e 120 salas, 20 execuções,
assertando `p95 < 3000 ms` (AC-06). Roda no CI com `--pool=threads --poolOptions.threads.singleThread`
para reduzir variância. Se falhar por ruído do runner, o critério é o p95 e não o máximo —
justamente por isso.

> **Nota de compatibilidade.** O Vitest 4 substituiu `poolOptions.threads.singleThread` por
> `maxWorkers: 1` + `fileParallelism: false`, que é o que `vitest.config.ts` usa no projeto
> `perf`. A intenção — execução em thread única para reduzir variância — é a mesma. Ajuste de
> API de ferramenta, não mudança de decisão; não requer emenda formal.

O benchmark roda com `K = 5` (o padrão de produção) e **relógio constante**, para medir o
algoritmo e não o orçamento de tempo. Com a busca local removida (D-03), o custo passa a ser
`K × (equipes × slots)` avaliações — determinístico e bem abaixo do teto, o que dá folga real
ao limite de 3 s em vez da folga aparente de 1 s que existia quando o refinamento consumia
2.000 ms por execução.

## 7.1 Perfil de parâmetros de teste

`TEST_PARAMS` (D-17), usado por toda a suíte do motor exceto o benchmark:

| Parâmetro | Valor | Motivo |
|---|---|---|
| `K` | 3 | first-fit + ordenação padrão + uma perturbada; preserva o sentido do portfólio a 60% do custo |
| `seed` | fixa | corpus e execuções reproduzíveis |
| `clock` | constante | `budgetExceeded` nunca dispara; determinismo total (Artigo II) |
| `now` | fixo | timestamps estáveis no hash do resultado |

**Meta: `npm run test:unit` abaixo de 90 s.** Se ultrapassar, reduz-se o **corpus** — número
de cenários —, **nunca as asserções** (Artigo X). A ordem de redução é: 200 → 120 cenários de
invariantes, depois 50 → 30 de baseline. O corpus metamórfico de 30 é o último a ceder,
porque encolhê-lo degrada a resolução da taxa de conformidade.

## 8. Testes de integração

`tests/api/`:

- `POST /api/optimize` cria exatamente um `OptimizationRun` com `engineVersion`, `inputHash`,
  `params` e os **pesos** preenchidos (AC-08);
- tentativa de `UPDATE`/`DELETE` em `OptimizationRun`, `Override` ou `RunDecision` falha —
  **sem exceção**, já que `decision` deixou de ser campo do run (AC-08, D-09);
- primeira chamada a `/decision` cria um `RunDecision`; a segunda no mesmo run retorna 409;
- decisão `ACCEPTED` atualiza `CurrentAllocation` para apontar ao run; `REJECTED` não altera;
- `POST /overrides` grava `fromRoomId`, `toRoomId`, autor e justificativa (AC-09);
- override que viola restrição rígida grava `overridesHardConstraint: true` e retorna aviso,
  sem bloquear (Artigo VI);
- override sem justificativa retorna 400;
- `POST /api/allocations/validate` devolve `checks[]` e `hardViolations[]` **sem persistir
  nada** — nenhum run, override ou decisão é criado pela chamada (RF-15);
- `GET /api/comparison` devolve o mesmo conjunto de chaves de métrica para os dois runs, sem
  campo ausente ou nulo em um lado só (AC-12);
- `GET /api/metrics` reflete as execuções criadas e **exclui runs com `isBaseline = true`**:
  criar um baseline não altera a taxa média de alocação exibida (AC-13).

## 9. Rastreabilidade

Preenchida com os nomes reais dos testes. Um critério de aceitação que não corresponde a um
teste automatizado é uma opinião (Artigo VIII); manter esta tabela atualizada é
responsabilidade de quem altera o motor.

| Critério | Verificado por |
|---|---|
| AC-01 | `invariants.test.ts › INV-01 — capacidade nunca excedida (AC-01) › vale nos 200 cenários` |
| AC-02 | `invariants.test.ts › INV-02 — nenhuma violação rígida (AC-02) › hardViolations é sempre vazio` |
| AC-03 | `invariants.test.ts › INV-05 › alternativesEvaluated ≥ 1 e topAlternatives entre 0 e 3` · `schema.test.ts › explanationSchema — AC-03` · `portfolio.test.ts › T-018 — allocate() › devolve resultado válido contra o schema` |
| AC-04 | `invariants.test.ts › INV-03 › toda equipe está em exatamente um dos dois lados` · `invariants.test.ts › INV-06 › state e reasonCode coerentes, suggestion não vazia` |
| AC-05 | `invariants.test.ts › INV-11 › o vencedor nunca aloca menos que a construção k=0` · `baseline-comparison.test.ts › AC-05 — o portfólio nunca pontua abaixo do first-fit` |
| AC-06 | `performance.test.ts › AC-06 — desempenho com 100 equipes e 120 salas › p95 abaixo de 3 s em 20 execuções` — medido: p50 31 ms, p95 39 ms |
| AC-07 | `metamorphic.test.ts › MR-07 — determinismo sob repetição (ESTRITA, AC-07) › 10 execuções produzem hash idêntico` · `portfolio.test.ts › T-018 › MR-07 antecipado` |
| AC-08 | `immutability.test.ts › Artigo VII — imutabilidade garantida por trigger` (6 testes) · `fluxo.test.ts › POST /api/optimize — AC-08` (6 testes) |
| AC-09 | `fluxo.test.ts › POST /api/runs/[id]/overrides — AC-09, Artigo VI` (3 testes, incl. a sobrescrita que viola restrição rígida e conclui) |
| AC-10 | `invariants.test.ts › INV-09 › o par pinado sai intacto, mesmo sendo a pior escolha` · `greedy.test.ts › pinagem (RF-17, AC-10)` (6 testes) |
| AC-11 | `invariants.test.ts › INV-10 › frase não vazia e restrição sacrificada citada quando existe` · `scoring.test.ts › score local completo — exemplo conferido à mão › decidingFactor é PREFERRED_FLOOR, não FIT` |
| AC-12 | `fluxo.test.ts › GET /api/comparison — AC-12 › devolve o mesmo conjunto de métricas para os dois runs` |
| AC-13 | `fluxo.test.ts › GET /api/metrics — AC-13 › exclui runs de baseline dos agregados` |

### Invariantes sem critério de aceitação próprio

| Invariante | Verificado por |
|---|---|
| INV-04 (RN-05, RN-06) | `invariants.test.ts › INV-04 › nunca aparece em allocations` |
| INV-07 (RN-02, RN-03, D-01) | `invariants.test.ts › INV-07 › nenhum slot é dividido, e FULL_DAY toma os dois` · `greedy.test.ts › Fase 2 — slot exclusivo (D-01)` |
| INV-08 (RF-08) | `invariants.test.ts › INV-08 › 0 ≤ J ≤ 100 e cada componente em [0,1]` |
| INV-12 (D-27) | `invariants.test.ts › INV-12 › nenhum NOT_MET em HARD, e todo NOT_MET está contado` · `schema.test.ts › constraintCheckSchema — D-27` |
| INV-13 (D-28) | `invariants.test.ts › INV-13 › derivado dos CAMPOS da equipe, não das linhas de Constraint` · `portfolio.test.ts › T-018 › INV-13` |

### Relações metamórficas

Todas em `metamorphic.test.ts`, sobre o corpus fixo de 30 cenários. As estatísticas
imprimem a taxa de conformidade no log do CI (D-04):

| Relação | Tipo | Conformidade medida |
|---|---|---|
| MR-01 adição de sala | estatística | 96,7% (29/30), pior desvio 1 equipe |
| MR-02 relaxamento de restrição | estatística | 100,0% (23/23) |
| MR-03 rótulos e permutação | **estrita** | 100% — pegou a dependência de ordem de entrada |
| MR-04 escala de capacidade | estatística | 96,7% (29/30), pior desvio 1 equipe |
| MR-05 remoção de equipe | estatística | 100,0% (29/29) |
| MR-06 equipe impossível | estrita + estatística | 100,0% (30/30) |
| MR-07 determinismo | **estrita** | 100% |

Os sete `reasonCode` do diagnóstico são assertados um a um em
`diagnose.test.ts › T-016 — os sete reasonCode são EMITIDOS, não só alcançáveis`.

### Contagem

```
test:unit   198 testes   10 arquivos   877 ms
test:api     34 testes    3 arquivos
test:perf     4 testes    1 arquivo
            ───────────
            236 testes
```

## 10. Pipeline CI/CD

`.github/workflows/ci.yml`, disparado em `push` e `pull_request`:

```
checkout → setup-node 24 + cache npm → npm ci
   ↓
npx prisma generate
   ↓
npm run lint
   ↓
npm run typecheck        (tsc --noEmit)
   ↓
npm run test:unit        (engine: unitários + invariantes + metamórficos + baseline)
   ↓
npm run test:api         (integração, SQLite temporário)
   ↓
npm run test:perf        (benchmark p95)
   ↓
npm run build
   ↓
upload de artefatos: relatório de cobertura + JSON do benchmark
```

Regras: falha em qualquer etapa reprova o build; `main` protegida exigindo o workflow
verde. O job de performance é `continue-on-error: false`, mas com 3 tentativas de retry
para absorver ruído do runner compartilhado.

> **Nota de posição do `prisma generate`.** O passo subiu para logo depois do `npm ci`,
> antes de `lint` e `typecheck`. No Prisma 7 o client é gerado como **código-fonte
> TypeScript** em `src/generated/prisma/`, dentro da árvore que o `tsc` compila: sem gerar
> antes, o typecheck falha por módulo inexistente. Na ordem original o client vinha depois,
> o que só funcionava quando ele morava em `node_modules`. Ajuste de arquitetura da
> ferramenta, não mudança de decisão; não requer emenda formal.

> **Nota de versão do Node.** O CI usa `setup-node 24`, alinhado ao Node local de
> desenvolvimento. `package.json` declara `"engines": { "node": ">=24" }` e o `.nvmrc` fixa a
> versão, para que máquina e runner não divirjam. Isto é ajuste de compatibilidade de
> ambiente, não decisão de arquitetura — não requer emenda formal.

O passo `test:unit` imprime, além do resultado, os **indicadores de qualidade** que não
reprovam o build mas evidenciam degradação entre versões: taxa de conformidade de cada
relação estatística (MR-01, MR-02, MR-04, MR-05, MR-06), delta médio de `J` contra o
first-fit e distribuição de `winningStart`. São eles que respondem à pergunta "como sabemos
que a nova versão não piorou?".

## 11. Riscos de qualidade específicos de sistemas com IA

Mapeados a partir do CT-AI e endereçados pelo desenho acima:

| Risco | Endereçamento |
|---|---|
| Ausência de oráculo | níveis 1 e 2 (invariantes + metamórficos) |
| Não determinismo | Artigo II + MR-07; parada por `maxIterations`, relógio injetado e constante nos testes (D-02) |
| Heurística sem garantia de monotonicidade | assertivas estatísticas sobre corpus fixo, com taxa de conformidade publicada (D-04) — a limitação é medida, não escondida |
| Viés de entrada / dependência de ordem | MR-03 |
| Degradação silenciosa entre versões | nível 3 + `ENGINE_VERSION` na auditoria |
| Opacidade da decisão | `explanation` obrigatória (AC-03) |
| Automation bias (confiar demais na máquina) | intervenção humana com registro (RF-14 a RF-17) e exibição das alternativas rejeitadas |
| Métrica inflada por comportamento inválido | Artigo IV + INV-03 |
| Falta de rastreabilidade | `OptimizationRun` imutável com hash de entrada |
