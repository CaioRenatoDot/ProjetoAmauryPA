# Evidência — Estratégia de testes

Data: 2026-08-29 · **236 testes** · `npm run test:unit` em **877 ms**

---

## O problema do oráculo

Para 85 equipes, 110 salas e 12 restrições não sabemos qual é a alocação ótima, e nenhuma
referência externa nos diz. **Não podemos testar comparando com a resposta certa, porque não
a temos.** A resposta é testar em quatro níveis, do mais forte ao mais fraco.

| Nível | Arquivo | Testes | Precisa de oráculo? |
|---|---|---|---|
| 1. Invariantes | `invariants.test.ts` | 13 sobre 200 cenários | não |
| 2. Metamórficos | `metamorphic.test.ts` | MR-01 a MR-07, corpus fixo de 30 | não |
| 3. Baseline | `baseline-comparison.test.ts` | 50 cenários | parcial |
| 4. Casos exatos | `diagnose.test.ts`, `scoring.test.ts` | valores à mão | sim |

## Nível 1 — Invariantes (200 cenários)

Valem **sempre**, sem tolerância nem limiar. Falha em qualquer uma é bug, não degradação.

```
INV-01  capacidade nunca excedida               INV-08  J ∈ [0,100], métricas ∈ [0,1]
INV-02  hardViolations sempre vazio             INV-09  alocação pinada nunca muda de sala
INV-03  nenhuma equipe some                     INV-10  summary coerente com decidingFactor
INV-04  sala indisponível/de outro setor        INV-11  dominância sobre o first-fit
INV-05  toda alocação tem justificativa         INV-12  NOT_MET coerente com softViolations
INV-06  exceção com estado e código coerentes   INV-13  recursos e acessibilidade respeitados
INV-07  um slot, uma equipe
```

**INV-13 é a invariante que teria pego o defeito de D-28** no dia em que ele nasceu: a
exigência de recursos não era verificada em 43 das 45 equipes, e o motor alocou uma equipe
que precisa de videoconferência numa sala sem videoconferência. Ela deriva dos **campos** da
equipe, não das linhas de `Constraint` — que era exatamente a leitura errada.

## Nível 2 — Relações metamórficas (corpus fixo de 30)

Saída real da suíte:

```
[conformidade] MR-01 adição de sala:          96.7% (29/30) · pior desvio 1
[conformidade] MR-02 relaxamento:            100.0% (23/23) · pior desvio 0
[conformidade] MR-04 escala de capacidade:    96.7% (29/30) · pior desvio 1
[conformidade] MR-05 remoção de equipe:      100.0% (29/29) · pior desvio 0
[conformidade] MR-06 equipe impossível:      100.0% (30/30) · pior desvio 0
```

MR-01, MR-02, MR-04, MR-05 e a segunda cláusula de MR-06 são **assertivas estatísticas**
(limiar 90%, ε = 1 equipe) sobre um corpus fixo. A monotonicidade não é propriedade de uma
heurística gulosa: acrescentar uma sala muda a trajetória da construção. Escrevê-las como
desigualdade estrita seria escrever um teste que falha por construção — e o Artigo X proíbe
afrouxar a asserção depois do fato. Medir e publicar o afastamento é a alternativa honesta.

**MR-03 e MR-07 permanecem estritas**: são propriedades do motor, não da heurística.

### MR-03 pegou um defeito real

Embaralhar os arrays de entrada mudava `A` de **0,4375 para 0,5625**. A causa: a construção
`k = 0` é o first-fit, que percorre as equipes na ordem de chegada **por desenho** (RF-09) —
e quando ela vence o portfólio, a dependência de ordem vaza para o resultado final.

Correção na origem: `allocate()` normaliza salas, setores, equipes e restrições por `id`
antes de qualquer decisão. "Ordem de cadastro" passa a significar ordem de `id`, e a saída
vira função do **conjunto** de entrada, não da sequência. MR-03 voltou a ser estrita.

Nenhuma revisão de código teria encontrado isso: a ordem do array não aparece em lugar nenhum
como decisão. Foi a relação metamórfica que a expôs.

## Nível 3 — Comparação com o baseline (50 cenários)

```
[qualidade] delta médio de J sobre o first-fit: 1.57 ponto(s)
[qualidade] vencedora por k: k=0:33 · k=1:15 · k=2:2
[qualidade] first-fit venceu em 33/50 cenários · trava de dominância ativa em 3
```

Duas asserções rígidas (AC-05), garantidas por construção pela regra de dominância (D-22):
`J(vencedor) ≥ J(first-fit)` e `teamsAllocated(vencedor) ≥ teamsAllocated(first-fit)`, em
100%. `O` permanece estatístico — entre as elegíveis, o maior `J` pode ter `O` menor.

O número `k=0:33` é o indicador desconfortável que o CI publica: **o first-fit vence em 33 de
50 cenários**. Está registrado em D-29 e no README como limitação conhecida.

## Nível 4 — Casos exatos

`scoring.test.ts` traz o exemplo de score conferido termo a termo à mão, e `diagnose.test.ts`
assere **cada um dos sete `reasonCode`** contra um cenário determinístico, com a causa e o
encaminhamento verificados.

## Desempenho (AC-06)

```
[benchmark] 120 salas × 100 equipes, K=5, 20 execuções ·
            p50 31 ms · p95 39 ms · máx 41 ms
```

Limite: 3.000 ms. **Folga de ~75×.** Roda com relógio constante e `budgetExceeded: false`,
para medir o algoritmo e não o orçamento de tempo — com o relógio real, o `timeBudgetMs`
poderia cortar construções e o número mediria a válvula.

## Defeitos encontrados pelos próprios testes

Nenhum destes veio de inspeção de código:

| Defeito | Quem pegou |
|---|---|
| Saída dependia da ordem do array de entrada | MR-03 |
| `swapPairs` podia sortear `i === j` e devolver a ordem intacta | teste de perturbação do portfólio |
| Válvula de tempo usava `>=` e disparava com relógio constante | teste do orçamento (D-02) |
| Exigência de recursos ignorada em 43 de 45 equipes | medição do seed; hoje coberta por INV-13 |
| `-0` nos termos de score atravessaria comparações estruturais | teste do exemplo à mão |
| As 5 salas em manutenção do seed eram sorteio que não garantia 5 | `seed-scenarios.test.ts` |
| Fixture de teste tipado com a união inteira, sem narrowing | `tsc`, com os testes verdes |

## Resumo da execução

```
 Test Files  10 passed (10)      test:unit   198 testes    877 ms
 Test Files   3 passed  (3)      test:api     34 testes
 Test Files   1 passed  (1)      test:perf     4 testes
```

Meta de D-17: `test:unit` abaixo de 90 s. Atual: **0,9 s**.
