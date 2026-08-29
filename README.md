# SIGEC — Sistema Inteligente de Gestão e Otimização de Espaços Corporativos

Protótipo full stack desenvolvido sob Spec Driven Development. O motor distribui 85 equipes
nas salas de um prédio de 9 andares, e **cada recomendação vem com a justificativa que permite
conferi-la**.

O critério central do desafio não é a quantidade de telas: é conseguir responder *por que
confiar nesta recomendação*. Este repositório tenta responder com números e com testes.

- Especificação e decisões: [`specs/`](specs/)
- Evidências capturadas de execuções reais: [`docs/evidencias/`](docs/evidencias/)
- Roteiro da apresentação: [`docs/apresentacao.md`](docs/apresentacao.md)

---

## Como rodar, a partir do clone

```bash
npm ci
cp .env.example .env          # DATABASE_URL aponta para prisma/dev.db
npx prisma generate           # o client é gerado como código-fonte em src/generated
npx prisma migrate deploy     # cria o banco do zero, com os triggers de auditoria
npx prisma db seed            # 110 salas, 8 setores, 85 equipes, 12 restrições
npm run dev                   # http://localhost:3000
```

Verificado num clone limpo, sem `.env` e sem banco: as onze etapas do pipeline passam e o
seed produz exatamente os mesmos números da máquina de origem.

**Roteiro de 2 minutos:** `/alocacao` → **Gerar Alocação Otimizada** → clique numa linha para
ler a justificativa → **Aceitar** → `/dashboard`, `/excecoes`, `/comparacao`.

## Como testar

```bash
npm run lint
npm run typecheck
npm run test:unit     # 198 testes — invariantes, metamórficos, baseline, unitários
npm run test:api      #  34 testes — rotas, imutabilidade, fluxo de auditoria
npm run test:perf     #   4 testes — benchmark p95 (AC-06)
npm run build
node scripts/verify-engine-isolation.mjs   # o Artigo I ainda morde?
```

---

## A função objetivo

O score global é uma nota de 0 a 100, e cada componente responde a uma pergunta diferente:

```
J = 100 × (0,40·A + 0,30·O + 0,15·P + 0,10·S + 0,05·C)
```

| Símbolo | Métrica | O que mede |
|---|---|---|
| `A` | taxa de alocação | equipes alocadas ÷ total |
| `O` | aproveitamento | pessoas ÷ capacidade, **só nos slots ocupados** |
| `P` | proximidade | pares `TEAM_PROXIMITY` atendidos ÷ total |
| `S` | restrições flexíveis | SOFT atendidas ÷ total ativas |
| `C` | compacidade | `1 − (média de andares distintos por setor − 1) ÷ 8` |

`A` domina porque alocar uma equipe a mais quase sempre vale mais que refinar a ocupação das
já alocadas. **Os pesos são constante versionada** (`engine/weights.ts`), não parâmetro de
requisição: runs com pesos diferentes não são comparáveis, e comparar runs é a função da
auditoria. Mudar um peso muda `ENGINE_VERSION`.

A unidade de alocação é o **slot** `(sala, turno)`, e um slot recebe **uma única equipe** —
capacidade sobrando não autoriza dividir. Uma equipe de dia inteiro ocupa os dois slots.

Três medidas de ocupação, com nomes distintos porque respondem a perguntas distintas: `O`
("usamos bem o que decidimos usar?"), `buildingOccupancy` ("quanto do prédio está em uso?") e
`idleSeats` (capacidade desperdiçada dentro dos slots ocupados). Chamar as três de "ocupação"
foi um erro que a revisão de spec pegou.

O motor é uma **função pura**: sem HTTP, sem banco, sem React, **sem relógio**. A duração é
medida na rota. Mesma entrada, mesma seed, saída byte a byte idêntica.

---

## Números de referência

Medidos sobre o seed (`seed = 20260101`), com `K = 5`. **São o baseline para detectar
regressão**: se uma mudança alterar qualquer um destes, é preciso saber por quê.

| Indicador | Valor |
|---|---|
| Equipes alocadas | **72 / 85 — 84,7%** |
| `J` | **72,14** |
| `O` · `buildingOccupancy` · `idleSeats` | 89,7% · 51,9% · 305 |
| Componentes | A=0,847 · O=0,897 · P=0,333 · S=0,400 · C=0,469 |
| Violações rígidas | **0** |
| Slots ocupados | 97 / 210 |

**As cinco construções do portfólio:**

| k | Ordenação | Alocadas | J | P | S |
|---|---|---|---|---|---|
| **0** | **first-fit** | **72** | **72,14** | 0,333 | 0,400 |
| 1 | padrão | 72 | 63,60 | 0,000 | 0,000 |
| 2 | perturbada | 72 | 63,52 | 0,000 | 0,000 |
| 3 | perturbada | 71 | 62,86 | 0,000 | 0,000 |
| 4 | perturbada | 72 | 63,15 | 0,000 | 0,000 |

**Qualidade da suíte** (impressa a cada build):

| Relação | Conformidade | Pior desvio |
|---|---|---|
| MR-01 adição de sala | 96,7% (29/30) | 1 equipe |
| MR-02 relaxamento | 100,0% (23/23) | 0 |
| MR-04 escala de capacidade | 96,7% (29/30) | 1 equipe |
| MR-05 remoção de equipe | 100,0% (29/29) | 0 |
| MR-06 equipe impossível | 100,0% (30/30) | 0 |

MR-03 e MR-07 são estritas e passam em 100%. Sobre 50 cenários gerados, o portfólio supera o
first-fit em **+1,57 ponto** de `J` em média.

**Desempenho (AC-06):** 120 salas × 100 equipes, 20 execuções — p50 **31 ms**, p95 **39 ms**,
contra o limite de 3.000 ms.

---

## O achado da MR-03

MR-03 diz que renomear e embaralhar a entrada não pode mudar a saída. Na primeira execução ela
falhou: **`A` saltava de 0,4375 para 0,5625 só por inverter os arrays de entrada.**

A causa não era um bug óbvio. A construção `k = 0` do portfólio é o first-fit, que percorre as
equipes na ordem de cadastro **por desenho** (RF-09) — e quando ela vence, essa dependência de
ordem vaza para o resultado final. O motor estava sendo função da *sequência* de entrada, não
do *conjunto*.

Correção na origem: `allocate()` normaliza salas, setores, equipes e restrições por `id` antes
de qualquer decisão. "Ordem de cadastro" passa a significar ordem de `id`.

**Nenhuma revisão de código teria encontrado isso**: a ordem do array não aparece em lugar
nenhum como decisão explícita. Foi a relação metamórfica que a expôs — e é a razão pela qual
os níveis 1 e 2 são a suíte principal, e não os testes de exemplo.

---

## Limitações conhecidas

Esta seção existe porque um sistema que só publica o que funciona não merece confiança.

### O motor é uma heurística

Não garantimos otimalidade nem monotonicidade estrita. Acrescentar uma sala pode, em casos
raros, reduzir em uma o número de equipes alocadas. Em vez de esconder, medimos: as relações
monotônicas são assertivas estatísticas com limiar de 90% e tolerância de 1 equipe, e a taxa
de conformidade é publicada a cada build.

**A garantia mínima é absoluta**, essa sim: a solução entregue **nunca é pior que o
first-fit**, nem em `J` nem em equipes alocadas (regra de dominância, D-22). Otimalidade é
aspiração; não regredir é obrigação.

### O first-fit é competitivo neste seed

**A heurística ingênua vence o portfólio em `J` sobre os dados de demonstração** — 72,14
contra 63,60 da melhor ordenação. A diferença está em `P` e `S`, não em `A`: a ordenação da
Fase 1 prioriza equipes de prioridade 1 e, ao fazê-lo, espalha os pares de proximidade; o
first-fit, percorrendo os ids em sequência, mantém os pares próximos por acaso.

Uma correção foi tentada — agrupar as equipes ligadas por `TEAM_PROXIMITY` na fila — e
**medida como pior**: o agrupamento acontece, mas `PROXIMITY` vale no máximo 20 pontos no
score local contra até 100 de `FIT`, e o motor continua preferindo o encaixe apertado. Está em
D-29 com a tabela.

Não mexemos nos pesos para inverter o placar. `J` é o que define o que "melhor" significa;
ajustá-lo depois de ver o resultado inverte a ordem das coisas.

### `BLOCKED_BY_SECTOR_SEPARATION` não aparece na demonstração

Dos sete códigos de motivo, seis são emitidos na execução sobre o seed. O sétimo é produzido
por 4 das 5 construções do portfólio, **mas não pela vencedora**. Ele está comprovado por
teste determinístico (`tests/engine/diagnose.test.ts`), **não pela execução do seed** — quem
assistir à demonstração não vai vê-lo na tela.

### Outras

- Divisão automática de equipes está fora de escopo: aparece só como sugestão calculada.
- Um resultado com `budgetExceeded: true` **não é reprodutível**. O flag existe para tornar a
  exceção visível na auditoria; sob o relógio constante dos testes ele é sempre falso.
- `/salas` (listagem), interface de pinagem e teste E2E ficaram fora do prazo. As duas
  primeiras estavam na ordem de corte; o motor já suporta pinagem e ela é coberta por AC-10.
- **O pipeline nunca rodou no servidor**: o repositório ainda não tem remoto. Foi validado
  comando a comando localmente e num clone limpo, mas sem `push` e sem proteção de branch o
  Artigo X não fecha.

---

## Arquitetura em uma página

```
src/engine/     função pura: sem HTTP, sem banco, sem React, sem relógio
src/lib/        fronteira — mapeadores, hash de entrada, execução, revalidação
src/app/api/    rotas: medem duração, persistem auditoria, aplicam a decisão humana
src/app/*/      telas: alocação, dashboard, exceções, comparação, equipes,
                restrições, auditoria
prisma/         schema, migração (com os triggers) e seed determinístico
tests/          engine (198) · api (34) · perf (4)
```

**O motor não conhece o banco.** Uma regra de lint proíbe `src/engine/**` de importar
`next/*`, Prisma, `app/`, `lib/` ou o client gerado — inclusive em `import type`, que é a
brecha mais tentadora. O CI recria um arquivo com as seis importações proibidas a cada build e
**reprova se o lint as aceitar**: a proteção é verificada, não apenas declarada.

**A auditoria é imutável por trigger no SQLite**, não por convenção. O Prisma expõe `update` e
`delete` em todo model; quem recusa é o banco, e a recusa vale para `$executeRaw`, para o
Prisma Studio e para acesso direto ao arquivo `.db`.

**A explicabilidade não consegue mentir.** O schema aceita três estados por restrição —
atendida, **não atendida** e não aplicável — e `NOT_MET` só é válido em restrição flexível.
Uma alocação não consegue afirmar conformidade que não tem, nem confessar violação que não
poderia ter cometido.

**A decisão final é humana.** Uma sobrescrita que viola restrição rígida é aceita, marcada e
avisada — nunca bloqueada. O que o sistema exige é a justificativa.

---

## Uso de IA no desenvolvimento

Todo o código foi escrito com Claude Code, sob o Artigo XI: **nada entra no repositório sem
que alguém consiga explicar, sem consultar a ferramenta, por que funciona e em que condição
quebra.**

Na prática, isso se traduziu em três mecanismos:

1. **Especificação antes de código.** A primeira sessão não escreveu uma linha: leu os cinco
   documentos e apontou 20 divergências entre eles. As 29 decisões de projeto estão em
   [`specs/05-decisoes-arquiteturais.md`](specs/05-decisoes-arquiteturais.md), cada uma com o
   problema, **a alternativa descartada** e o motivo. É esse registro, e não o volume de
   código, que demonstra controle sobre o que foi gerado.
2. **Specs congeladas.** A partir de 2026-08-28, nenhuma divergência encontrada durante a
   implementação foi resolvida no código: cada uma voltou como emenda formal. D-27 (a
   explicabilidade podia mentir) e D-28 (a exigência de recursos não era verificada em 43 de
   45 equipes) nasceram assim.
3. **Testes como oráculo, não como carimbo.** Sete defeitos deste projeto foram encontrados
   pelos próprios testes, não por leitura de código — entre eles a dependência de ordem de
   entrada da MR-03, uma perturbação de portfólio que devolvia a ordem intacta e uma válvula
   de tempo que disparava com relógio constante.

Duas vezes um teste falhou e **o teste é que estava errado**: uma afirmação sobre ponto
flutuante que era factualmente falsa, e um teste de pinagem que reimplementava os filtros à
mão e esquecia um deles. Nos dois casos a correção do teste foi justificada por escrito, como
o Artigo X exige. Nenhuma asserção foi afrouxada para o build passar.
