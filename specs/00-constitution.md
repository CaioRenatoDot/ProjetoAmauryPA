# Constituição do Projeto — SIGEC

**Sistema Inteligente de Gestão e Otimização de Espaços Corporativos**

Versão: 1.0 · Status: ativa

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
avaliadas e as 3 melhores alternativas rejeitadas com seus scores. Alocação sem
justificativa é dado inválido e deve falhar na validação de schema.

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
imutáveis — sem `UPDATE`, sem `DELETE`.

## Artigo VIII — Critérios de aceitação são executáveis

Um critério de aceitação que não corresponde a um teste automatizado é uma opinião. Cada
`AC-xx` da especificação referencia o arquivo e o nome do teste que o verifica. A tabela
de rastreabilidade em `03-test-strategy.md` deve estar completa antes da demonstração.

## Artigo IX — Sem oráculo exato, testamos relações

Não sabemos qual é a alocação ótima para 87 equipes e 108 salas. Portanto a suíte
principal do motor é composta por invariantes e testes metamórficos sobre cenários
gerados, não por saídas esperadas fixas. Testes com saída fixa são permitidos apenas em
cenários pequenos (≤ 5 equipes) onde a solução ótima é verificável à mão.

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

| Data | Artigo | Mudança | Motivo |
|------|--------|---------|--------|
| —    | —      | versão inicial | — |
