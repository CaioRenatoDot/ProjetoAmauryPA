# Estratégia de Testes e Qualidade — SIGEC

Versão: 1.0 · Contexto: ISTQB CT-AI · Governado por `00-constitution.md` (Artigos VIII–X)

---

## 1. O problema do oráculo

Para 85 equipes, 110 salas e 12 restrições, o espaço de soluções é grande demais para que
conheçamos a alocação ótima. Não existe saída esperada a ser comparada. A consequência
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
| INV-01 | Para toda sala e todo turno: Σ pessoas alocadas ≤ capacidade | AC-01 |
| INV-02 | `result.hardViolations` é sempre vazio | AC-02 |
| INV-03 | Toda equipe aparece exatamente uma vez, em `allocations` **ou** em `unallocated` — nunca nas duas, nunca em nenhuma | AC-04 |
| INV-04 | Nenhuma sala indisponível ou reservada a outro setor aparece em `allocations` | RN-05, RN-06 |
| INV-05 | Toda alocação valida contra o schema Zod de `Explanation`, com `alternativesEvaluated ≥ 1` | AC-03 |
| INV-06 | Todo item de `unallocated` tem `reasonCode` de enum válido e `suggestion` não vazia | AC-04 |
| INV-07 | Turnos conflitantes (`FULL_DAY` × qualquer) nunca coexistem na mesma sala | RN-02 |
| INV-08 | `0 ≤ score ≤ 100` e cada métrica componente ∈ [0, 1] | RF-08 |

## 4. Nível 2 — Relações metamórficas

Arquivo `tests/engine/metamorphic.test.ts`. Cada relação executa o motor sobre um cenário
base `S`, aplica uma transformação `T`, executa de novo com **a mesma seed** e compara.

### MR-01 — Adição de recurso não reduz alocação
`T`: adicionar uma sala nova, sem alterar nada mais.
**Esperado:** `teamsAllocated(T(S)) ≥ teamsAllocated(S)`.
*Racional:* aumentar a oferta não pode diminuir a demanda atendida.
*Corresponde ao Teste 2 do enunciado.*

### MR-02 — Relaxamento de restrição não piora a solução
`T`: desativar uma restrição `SOFT` ou `HARD` ativa.
**Esperado:** `J(T(S)) ≥ J(S) − ε`, com **ε = 1,0 ponto** de score.
*Racional:* remover restrição só amplia o espaço de soluções. A tolerância existe porque o
algoritmo é heurístico — a busca local pode, ocasionalmente, seguir uma trajetória pior no
espaço ampliado. **Isso é uma limitação documentada, não um bug tolerado:** o valor de ε é
fixo, versionado, e qualquer regressão acima dele reprova o build. Se ε precisar aumentar,
isso é sinal de degradação do motor e exige investigação registrada.
*Corresponde ao Teste 3 do enunciado.*

### MR-03 — Invariância a rótulos e permutação
`T`: renomear todas as equipes e salas (sufixo aleatório) e embaralhar a ordem dos arrays
de entrada, preservando ids e atributos numéricos.
**Esperado:** `J(T(S)) === J(S)` exatamente, e o multiconjunto de pares
`(tamanho da equipe, capacidade da sala)` é idêntico.
*Racional:* nomes não são informação de decisão. Falha aqui revela dependência acidental de
ordem de entrada — um dos bugs mais comuns em heurísticas gulosas.
*Corresponde ao Teste 4 do enunciado.*

### MR-04 — Escala de capacidade é monotônica
`T`: multiplicar a capacidade de todas as salas por `k ≥ 1` (arredondando para baixo).
**Esperado:** `teamsAllocated(T(S)) ≥ teamsAllocated(S)`.

### MR-05 — Remoção de equipe não prejudica as demais
`T`: remover uma equipe alocada.
**Esperado:** as equipes restantes que estavam alocadas continuam alocadas, e
`teamsAllocated(T(S)) ≥ teamsAllocated(S) − 1`.

### MR-06 — Equipe impossível é sempre reportada
`T`: adicionar uma equipe cujo tamanho excede a maior capacidade do prédio.
**Esperado:** ela aparece em `unallocated` com `reasonCode ===
"NO_ROOM_WITH_SUFFICIENT_CAPACITY"`, e as métricas das demais equipes não mudam.
*Corresponde ao cenário da Equipe Delta (§11 do enunciado).*

### MR-07 — Determinismo sob repetição
`T`: nenhuma (identidade), 10 execuções.
**Esperado:** hash SHA-256 do resultado idêntico nas 10.
*Verifica AC-07 e sustenta todas as demais relações.*

> Toda relação metamórfica roda sobre 30 cenários gerados. Falhas reportam o cenário
> minimizado por `fast-check`, o que dá um caso reproduzível para depuração.

## 5. Nível 3 — Comparação com baseline

`tests/engine/baseline-comparison.test.ts`, 50 cenários:

- A ocupação média da solução otimizada é ≥ à do *first-fit* em ≥ 90% dos cenários (AC-05);
- O número de equipes alocadas nunca é menor que o do *first-fit* (regra rígida, 100%);
- Registro do delta médio de `J`, impresso no log do CI como indicador de qualidade.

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
- 2 equipes `MORNING` e `AFTERNOON` e 1 sala: ambas na mesma sala (RN-02);
- 2 equipes `FULL_DAY` e 1 sala: uma alocada, outra em `unallocated` com motivo
  `ALL_CANDIDATES_OCCUPIED_IN_SHIFT`.

## 7. Testes de desempenho

`tests/engine/performance.test.ts` — cenário fixo de 100 equipes e 120 salas, 20 execuções,
assertando `p95 < 3000 ms` (AC-06). Roda no CI com `--pool=threads --poolOptions.threads.singleThread`
para reduzir variância. Se falhar por ruído do runner, o critério é o p95 e não o máximo —
justamente por isso.

## 8. Testes de integração

`tests/api/`:

- `POST /api/optimize` cria exatamente um `OptimizationRun` com `engineVersion`, `inputHash`
  e `params` preenchidos (AC-08);
- tentativa de `UPDATE`/`DELETE` em `OptimizationRun` falha (AC-08);
- segunda chamada a `/decision` no mesmo run retorna 409;
- `POST /overrides` grava `fromRoomId`, `toRoomId`, autor e justificativa (AC-09);
- override que viola restrição rígida grava `overridesHardConstraint: true` e retorna aviso,
  sem bloquear (Artigo VI);
- override sem justificativa retorna 400;
- `GET /api/metrics` reflete as execuções criadas.

## 9. Rastreabilidade

| Critério | Verificado por |
|---|---|
| AC-01 | `invariants.test.ts › INV-01 capacidade nunca excedida` |
| AC-02 | `invariants.test.ts › INV-02 nenhuma violação rígida` |
| AC-03 | `invariants.test.ts › INV-05 toda alocação tem justificativa` |
| AC-04 | `invariants.test.ts › INV-03, INV-06` |
| AC-05 | `baseline-comparison.test.ts › otimizado supera first-fit` |
| AC-06 | `performance.test.ts › p95 abaixo de 3s` |
| AC-07 | `metamorphic.test.ts › MR-07 determinismo` |
| AC-08 | `api/runs.test.ts › auditoria imutável` |
| AC-09 | `api/overrides.test.ts › intervenção registrada` |

Esta tabela é entregável. Mantê-la atualizada é responsabilidade de quem altera o motor.

## 10. Pipeline CI/CD

`.github/workflows/ci.yml`, disparado em `push` e `pull_request`:

```
checkout → setup-node 20 + cache npm → npm ci
   ↓
npm run lint
   ↓
npm run typecheck        (tsc --noEmit)
   ↓
npx prisma generate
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

## 11. Riscos de qualidade específicos de sistemas com IA

Mapeados a partir do CT-AI e endereçados pelo desenho acima:

| Risco | Endereçamento |
|---|---|
| Ausência de oráculo | níveis 1 e 2 (invariantes + metamórficos) |
| Não determinismo | Artigo II + MR-07 |
| Viés de entrada / dependência de ordem | MR-03 |
| Degradação silenciosa entre versões | nível 3 + `ENGINE_VERSION` na auditoria |
| Opacidade da decisão | `explanation` obrigatória (AC-03) |
| Automation bias (confiar demais na máquina) | intervenção humana com registro (RF-14 a RF-17) e exibição das alternativas rejeitadas |
| Métrica inflada por comportamento inválido | Artigo IV + INV-03 |
| Falta de rastreabilidade | `OptimizationRun` imutável com hash de entrada |
