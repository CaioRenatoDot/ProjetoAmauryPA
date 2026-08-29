# Evidência — Explicabilidade

Data: 2026-08-29 · `ENGINE_VERSION = allocation-engine-v1` · seed 42 sobre os dados de seed

Saídas capturadas do motor, não descrições do que ele deveria fazer.

---

## 1. Toda alocação carrega justificativa completa

Recorte real de uma alocação que **sacrificou uma restrição flexível** — o caso que
importa, porque é onde a explicabilidade pode mentir:

```json
{
  "teamName": "Logística Pesquisa 1",
  "teamSize": 42,
  "roomCode": "706",
  "capacity": 42,
  "floor": 7,
  "occupancy": 1,
  "explanation": {
    "summary": "Melhor aproveitamento entre as candidatas: ocupação de 100%. Em troca, abriu mão de: MAX_OCCUPANCY_RATIO (42/42 = 100% > 95%).",
    "checks": [
      { "constraint": "MIN_CAPACITY",        "severity": "HARD", "status": "PASS",    "detail": "42 ≤ 42" },
      { "constraint": "NO_TIME_CONFLICT",    "severity": "HARD", "status": "PASS",    "detail": "slot(s) de manhã da sala 706 livres" },
      { "constraint": "MAX_OCCUPANCY_RATIO", "severity": "SOFT", "status": "NOT_MET", "detail": "42/42 = 100% > 95%" }
    ],
    "alternativesEvaluated": 17,
    "topAlternatives": [
      { "roomCode": "704", "capacity": 45, "score": 108.33, "reason": "ocupação 93%, aproveitamento menor da sala" },
      { "roomCode": "405", "capacity": 42, "score": 100.00, "reason": "ocupação 100%, não fica no andar preferido" },
      { "roomCode": "202", "capacity": 44, "score": 95.45,  "reason": "ocupação 95%, não fica no andar preferido" }
    ],
    "decidingFactor": "FIT"
  }
}
```

Três coisas a observar:

- **`detail` traz os números, não a regra.** `"42 ≤ 42"`, não `"capacidade suficiente"`. O
  Coordenador Geral consegue **conferir a conta**; uma frase que reafirma a regra pede fé.
- **A frase-resumo confessa o custo.** "Em troca, abriu mão de: MAX_OCCUPANCY_RATIO
  (42/42 = 100% > 95%)". Uma justificativa que informa o ganho e omite o sacrifício não é
  justificativa.
- **17 candidatas foram pontuadas** e as três melhores rejeitadas aparecem com o score e o
  motivo da rejeição.

## 2. A explicabilidade não consegue mentir

O status `NOT_MET` existe porque, sem ele, uma restrição flexível descumprida só teria dois
destinos, ambos falsos: virar `NOT_APPLICABLE` — afirmando que não incidia — ou sumir da
lista, deixando o usuário ler "tudo atendido" (D-27).

O schema Zod fecha os dois lados:

```
tests/engine/schema.test.ts › constraintCheckSchema — D-27
  ✓ aceita NOT_MET em restrição SOFT
  ✓ rejeita NOT_MET em restrição HARD (Artigo III)
```

Uma alocação **não consegue afirmar conformidade que não tem**, nem **confessar violação que
não poderia ter cometido**. `NOT_MET` em restrição rígida é impossível por schema, porque
uma alocação que viola `HARD` não é produzida — ela é filtrada antes.

## 3. `decidingFactor` é comparativo, não o maior termo

Exemplo trabalhado, conferido à mão em `tests/engine/scoring.test.ts`:

| Termo | Sala 704 | Sala 802 | Diferença |
|---|---|---|---|
| `FIT` | 93,33 | 84,00 | +9,33 |
| `PREFERRED_FLOOR` | 15 | 0 | **+15,00** |
| `PROXIMITY` | 20 | 10 | +10,00 |
| `SPECIALTY_WASTE` | 0 | 0 | 0 |
| `SECTOR_CENTROID` | −1,25 | 0 | −1,25 |
| **total** | **127,08** | **94,00** | |

`decidingFactor = PREFERRED_FLOOR`. `FIT` é o **maior termo em valor absoluto nas duas
candidatas** — apontá-lo seria verdadeiro e inútil: não diz por que *esta* sala venceu,
apenas que salas costumam ter capacidade.

Há dois valores que não são termos de score, e existem para não inventar razão:
`ONLY_CANDIDATE` (não houve comparação) e `TIE_BREAK_ID` (as duas primeiras empataram em
todos os termos e decidiu o identificador).

## 4. Nenhuma equipe some, e cada exceção tem encaminhamento computado

Os **sete** códigos de motivo, com a equipe do seed que produz cada um:

| `reasonCode` | Equipe |
|---|---|
| `NO_ROOM_WITH_SUFFICIENT_CAPACITY` | Delta (92p) |
| `NO_ROOM_WITH_REQUIRED_RESOURCES` | Instrumentação Crítica (12p) |
| `NO_ACCESSIBLE_ROOM` | Inclusão Corporativa (65p) |
| `FLOOR_RESTRICTION_TOO_NARROW` | Auditoria Regulatória (40p) |
| `BLOCKED_BY_SECTOR_RESERVATION` | Prototipagem Marketing (25p) |
| `ALL_CANDIDATES_OCCUPIED_IN_SHIFT` | 8 equipes, incl. as Convenções Regionais |
| `BLOCKED_BY_SECTOR_SEPARATION` | **não emitido nesta execução** — ver ressalva abaixo |

Encaminhamento **calculado**, não genérico:

```json
{
  "reasonCode": "NO_ROOM_WITH_SUFFICIENT_CAPACITY",
  "state": "INFEASIBLE_FROM_START",
  "cause": "Maior capacidade disponível: 80 (sala 101).",
  "suggestion": "Nenhum relaxamento resolve: o prédio não tem sala para 92 pessoas. Dividir em 2 subequipes de até 80 pessoas, ou usar a sala 101 em dois turnos."
}
```

```json
{
  "reasonCode": "NO_ACCESSIBLE_ROOM",
  "cause": "Maior sala acessível: 54 lugares (sala 311), abaixo das 65 pessoas da equipe.",
  "relaxations": [
    {
      "constraintId": "implicit:REQUIRE_ACCESSIBILITY",
      "kind": "REQUIRE_ACCESSIBILITY",
      "roomsUnlocked": 2,
      "description": "desativar REQUIRE_ACCESSIBILITY para Inclusão Corporativa liberaria 2 salas compatíveis"
    }
  ]
}
```

O número **2** não é estimativa: o diagnóstico reexecuta a análise de viabilidade
desativando uma restrição por vez e conta as salas que cada relaxamento liberaria (RF-13).

### Ressalva sobre `BLOCKED_BY_SECTOR_SEPARATION`

Ele é produzido por **4 das 5 construções** do portfólio, mas não pela vencedora — que neste
seed é o first-fit (D-29). Está comprovado por teste determinístico
(`tests/engine/diagnose.test.ts › BLOCKED_BY_SECTOR_SEPARATION — sala LIVRE, barrada pela
separação`), **não pela execução do seed**. Quem assistir à demonstração não o verá na tela.
