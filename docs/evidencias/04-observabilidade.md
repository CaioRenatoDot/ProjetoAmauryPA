# Evidência — Observabilidade do motor

Data: 2026-08-29 · RF-25, RF-26, AC-13

---

## O que a tela de monitoramento mostra

Saída real de `GET /api/metrics` depois de uma sessão de demonstração:

```
execuções                 103   (runs de baseline EXCLUÍDOS)
última duração             62 ms
p50 / p95              12 / 12 ms
taxa média de alocação   89.0%
ocupação média           (média de O sobre os runs do portfólio)
conflitos flexíveis        somatório de softViolations
violações rígidas             0   ← esperado sempre 0
intervenções manuais         43
erros do motor                0
série                 últimas 20 execuções (taxa, duração, J)
```

## Por que o baseline fica de fora

`GET /api/metrics` filtra `isBaseline = false` (D-14, AC-13). Incluir execuções da heurística
ingênua nos agregados do motor mediria a coisa errada: a taxa média cairia por causa do
baseline, não por degradação do motor — e a queda seria interpretada como problema onde não
há.

Verificado por teste:

```
tests/api/fluxo.test.ts › GET /api/metrics — AC-13
  ✓ exclui runs de baseline dos agregados
  ✓ reflete as execuções do portfólio e as intervenções manuais
```

O primeiro executa `POST /api/optimize/baseline` entre duas leituras de `/api/metrics` e
exige que a contagem **não** mude.

## Indicadores que o CI publica a cada build

Além dos testes passarem, o pipeline imprime os números que evidenciam degradação **antes**
de ela virar falha:

```
[conformidade] MR-01 adição de sala:          96.7% (29/30) · pior desvio 1
[conformidade] MR-02 relaxamento:            100.0% (23/23) · pior desvio 0
[conformidade] MR-04 escala de capacidade:    96.7% (29/30) · pior desvio 1
[conformidade] MR-05 remoção de equipe:      100.0% (29/29) · pior desvio 0
[conformidade] MR-06 equipe impossível:      100.0% (30/30) · pior desvio 0

[qualidade] delta médio de J sobre o first-fit: 1.57 ponto(s)
[qualidade] vencedora por k: k=0:33 · k=1:15 · k=2:2
[qualidade] first-fit venceu em 33/50 cenários · trava de dominância ativa em 3

[benchmark] 120 salas × 100 equipes, K=5, 20 execuções ·
            p50 31 ms · p95 39 ms · máx 41 ms
```

Uma relação que cai de 100% para 91% **ainda passa** no build — o limiar é 90%. É justamente
essa queda que precisa ficar visível antes de virar 89% e reprovar. O indicador existe para
ser lido, não para bloquear.

A distribuição `vencedora por k` é o alarme silencioso do portfólio: se `k=0` passar a vencer
em quase tudo, a diversificação deixou de agregar. Hoje ele já vence em 33 de 50, e isso está
registrado como limitação conhecida (D-29), não escondido.

## Erros do motor são persistidos

`POST /api/optimize` captura exceções, grava em `EngineError` com mensagem e stack, marca o
run como `FAILED` e propaga. O contador aparece no monitoramento. Hoje: **0**.

## O motor não se cronometra

A duração é medida **na rota**, não dentro de `allocate()` (D-02, Artigo II). Se o motor
lesse o relógio, a saída deixaria de ser função apenas da entrada e o determinismo cairia
junto com AC-07, MR-07 e a reprodução de auditoria.

```
tests/api/fluxo.test.ts
  ✓ a ROTA mede a duração; o motor não a devolve (D-02)
```

`AllocationResult` não tem `durationMs` nem `runId` — a resposta da API é o resultado do
motor **mais** o que a rota acrescenta.
