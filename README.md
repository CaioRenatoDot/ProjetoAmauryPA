# SIGEC — Sistema Inteligente de Gestão e Otimização de Espaços Corporativos

Protótipo desenvolvido sob Spec Driven Development. O motor de alocação distribui equipes em
salas de um prédio de 9 andares, e cada recomendação vem acompanhada da justificativa que
permite conferi-la.

A especificação é a fonte da verdade e está em [`specs/`](specs/). As decisões de projeto —
com o problema, a alternativa descartada e o motivo — estão em
[`specs/05-decisoes-arquiteturais.md`](specs/05-decisoes-arquiteturais.md).

## Como rodar

```bash
npm ci
npx prisma generate          # o client é gerado como código-fonte em src/generated
npx prisma migrate deploy    # cria o banco do zero, com os triggers de auditoria
npx prisma db seed           # 110 salas, 8 setores, 85 equipes, 12 restrições
npm run dev
```

O `.env` não é versionado; copie de `.env.example`.

## Como testar

```bash
npm run lint
npm run typecheck
npm run test:unit    # motor: unitários, invariantes, metamórficos, baseline
npm run test:api     # integração das rotas, sobre os dados de seed
npm run test:perf    # benchmark p95 (AC-06)
node scripts/verify-engine-isolation.mjs   # o Artigo I ainda morde?
```

---

## Números de referência — Portão 2

Medidos sobre os dados de seed (`seed = 20260101`), com `K = 5`. **São o baseline para
detectar regressão futura**: se uma mudança no motor alterar qualquer um destes números, é
preciso saber por quê antes de aceitar.

| Indicador | Valor |
|---|---|
| Equipes alocadas | **72 / 85 — 84,7%** |
| `J` (score global) | **72,14** |
| `O` — aproveitamento dos slots em uso | **89,7%** |
| `buildingOccupancy` — ocupação do prédio | **51,9%** |
| `idleSeats` — assentos ociosos nos slots ocupados | **305** |
| Componentes | A=0,847 · O=0,897 · P=0,333 · S=0,400 · C=0,469 |
| Violações rígidas | **0** |
| Slots ocupados | 97 / 210 |

### As cinco construções do portfólio

| k | Ordenação | Alocadas | J | P | S |
|---|---|---|---|---|---|
| **0** | **first-fit (ordem de id)** | **72** | **72,14** | 0,333 | 0,400 |
| 1 | padrão da Fase 1 | 72 | 63,60 | 0,000 | 0,000 |
| 2 | padrão perturbada | 72 | 63,52 | 0,000 | 0,000 |
| 3 | padrão perturbada | 71 | 62,86 | 0,000 | 0,000 |
| 4 | padrão perturbada | 72 | 63,15 | 0,000 | 0,000 |

### Qualidade da suíte

| Relação metamórfica | Conformidade | Pior desvio |
|---|---|---|
| MR-01 adição de sala | 96,7% (29/30) | 1 equipe |
| MR-02 relaxamento de restrição | 100,0% (23/23) | 0 |
| MR-04 escala de capacidade | 96,7% (29/30) | 1 equipe |
| MR-05 remoção de equipe | 100,0% (29/29) | 0 |
| MR-06 equipe impossível | 100,0% (30/30) | 0 |

MR-03 (invariância a rótulos e permutação) e MR-07 (determinismo) são **estritas** e passam
em 100%. Sobre 50 cenários gerados, o portfólio supera o first-fit em `J` por **+1,57 ponto**
em média.

**Desempenho (AC-06):** 120 salas × 100 equipes, 20 execuções — p50 **34 ms**, p95 **40 ms**,
contra o limite de 3.000 ms.

---

## Limitações conhecidas

Esta seção existe porque um sistema que só publica o que funciona não merece confiança.

### O motor é uma heurística

Não garantimos otimalidade nem monotonicidade estrita. Acrescentar uma sala pode, em casos
raros, reduzir em uma o número de equipes alocadas — a construção gulosa muda de trajetória.
Em vez de esconder isso, medimos: as relações metamórficas monotônicas são assertivas
estatísticas com limiar de 90% e tolerância de 1 equipe, e a taxa de conformidade é publicada
a cada build (tabela acima).

### O first-fit é competitivo neste seed

**A heurística ingênua vence o portfólio em `J` sobre os dados de demonstração** (72,14 contra
63,60 da melhor ordenação). A diferença está em `P` e `S`, não em `A`: a ordenação da Fase 1
prioriza equipes de prioridade 1 e, ao fazê-lo, espalha os pares de proximidade pelo prédio;
o first-fit, percorrendo os ids em sequência, mantém os pares próximos por acaso.

Foi tentada uma correção — agrupar as equipes ligadas por `TEAM_PROXIMITY` na fila — e ela
**não funcionou**: o agrupamento acontece, mas `PROXIMITY` vale no máximo 20 pontos no score
local contra até 100 de `FIT`, e o motor continua preferindo o encaixe apertado. A medição
está registrada em D-29.

Não mexemos nos pesos para inverter o placar. `J` é o que define o que "melhor" significa;
ajustá-lo depois de ver o resultado inverte a ordem das coisas.

**O que o portfólio entrega hoje é a garantia de não regressão** (D-22): a solução devolvida
nunca é pior que o first-fit, nem em `J` nem em equipes alocadas. É menos do que se esperava,
e é real.

### `BLOCKED_BY_SECTOR_SEPARATION` não aparece na demonstração

Dos sete códigos de motivo do diagnóstico, seis são emitidos na execução sobre o seed. O
sétimo — `BLOCKED_BY_SECTOR_SEPARATION` — é produzido por 4 das 5 construções do portfólio,
mas não pela vencedora. **Ele está comprovado por teste determinístico**
(`tests/engine/diagnose.test.ts`), **não pela execução do seed.** Quem assistir à
demonstração não vai vê-lo na tela.

### Outras

- Divisão automática de equipes está fora de escopo: aparece apenas como sugestão calculada.
- Um resultado com `budgetExceeded: true` não é reprodutível. O flag existe para tornar essa
  exceção visível na auditoria; sob o relógio constante dos testes ele é sempre falso.
- Reserva de sala a múltiplos setores, busca local sobre a solução construída e autenticação
  real estão fora de escopo (`01-specification.md` §7).

---

## Arquitetura em uma página

```
src/engine/     função pura: sem HTTP, sem banco, sem React, sem relógio
src/lib/        fronteira — mapeadores, hash de entrada, execução, revalidação
src/app/api/    rotas: medem duração, persistem auditoria, aplicam decisão humana
prisma/         schema, migração (com os triggers de imutabilidade) e seed
tests/          engine (unit) · api (integração) · e2e
```

**O motor não conhece o banco.** Uma regra de lint proíbe `src/engine/**` de importar
`next/*`, Prisma, `app/`, `lib/` ou o client gerado — inclusive em `import type`, que é a
brecha mais tentadora. O CI recria um arquivo com as seis importações proibidas a cada build
e **reprova se o lint as aceitar**: a proteção é verificada, não apenas declarada. Ver
[`docs/evidencias/isolamento-do-motor.md`](docs/evidencias/isolamento-do-motor.md).

**A auditoria é imutável por trigger no SQLite**, não por convenção da camada de dados. O
Prisma expõe `update` e `delete` em todo model; quem recusa a operação é o banco, e a recusa
vale para `$executeRaw`, para o Prisma Studio e para acesso direto ao arquivo `.db` (D-25).

**A explicabilidade não consegue mentir.** O schema Zod aceita três estados por restrição —
atendida, **não atendida** e não aplicável — e `NOT_MET` só é válido em restrição flexível.
Uma alocação não consegue afirmar conformidade que não tem, nem confessar violação que não
poderia ter cometido (D-27).

## Uso de IA no desenvolvimento

Todo o código foi escrito com Claude Code, sob a regra do Artigo XI: nada entra no
repositório sem que alguém consiga explicar **por que funciona** e **em que condição quebra**,
sem consultar a ferramenta. As decisões de projeto estão registradas em
`specs/05-decisoes-arquiteturais.md` com o problema e a alternativa descartada — é esse
registro, e não o volume de código, que demonstra o controle sobre o que foi gerado.

Vários defeitos deste projeto foram encontrados pelos próprios testes, não por inspeção: a
dependência de ordem de entrada que MR-03 pegou, a perturbação do portfólio que devolvia a
ordem intacta, a válvula de tempo que disparava com relógio constante, e a exigência de
recursos que não era verificada em 43 de 45 equipes.
