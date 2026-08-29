# Especificação Funcional — SIGEC

Versão: 1.1 · Escopo: protótipo funcional (MVP), 1 semana

Este documento descreve **o que** o sistema faz. Decisões de implementação estão em
`02-technical-plan.md`. Regras invioláveis estão em `00-constitution.md`.

---

## 1. Contexto

Multinacional com ~7.000 funcionários em um prédio de 9 andares. A distribuição de salas
(reunião, treinamento, auditório, laboratório, projeto, colaborativo) é feita manualmente,
gerando ociosidade, conflitos de horário, equipes em ambientes inadequados e decisões
não justificáveis.

O sistema recebe salas, setores, equipes e restrições e produz uma proposta otimizada de
distribuição, explicável, auditável e sujeita a revisão humana.

**Escopo populacional.** As equipes cadastradas representam apenas a população que **disputa
espaços compartilhados** — reuniões, treinamentos, laboratórios, projetos — algo em torno de
3.000 pessoas. Os ~7.000 funcionários do prédio incluem posições fixas que não concorrem por
essas salas. O `headcount` do setor é, portanto, **contexto exibido, nunca denominador** de
qualquer métrica de alocação (ver RF-18).

## 2. Personas

**Coordenador Geral (CG)** — administra o inventário físico do prédio. Cadastra salas,
disponibiliza conjuntos de salas por setor, executa a otimização global, analisa conflitos,
aprova, rejeita ou ajusta manualmente as sugestões. Único perfil com acesso ao dashboard
executivo, à auditoria e ao monitoramento do motor.

**Coordenador de Setor (CS)** — responsável por um setor (Tecnologia, RH, Financeiro,
Jurídico, Marketing, Comercial, Operações, P&D). Informa equipes, tamanhos, horários,
requisitos de equipamento, acessibilidade, preferência de andar e restrições específicas.
Enxerga apenas o próprio setor.

> Autenticação real está **fora de escopo**. O perfil é selecionado em um seletor no
> cabeçalho e propagado como `X-User-Role` / `X-User-Id`. Isso é suficiente para
> demonstrar segregação de visão e para preencher o autor nos registros de auditoria.

## 3. Entidades

### 3.1 Sala (`Room`)
| Campo | Tipo | Regra |
|---|---|---|
| `id` | string | identificador estável |
| `code` | string | ex.: "704" — único |
| `floor` | int | 1..9 |
| `capacity` | int | > 0 |
| `type` | enum | `MEETING` \| `TRAINING` \| `AUDITORIUM` \| `LAB` \| `PROJECT` \| `COLLAB` |
| `resources` | enum[] | `PROJECTOR`, `VIDEOCONF`, `WHITEBOARD`, `LAB_BENCH`, `HIGH_POWER`, `SOUND_SYSTEM` |
| `accessible` | bool | acessibilidade física |
| `available` | bool | fora de manutenção |
| `reservedForSectorId` | `string \| null` | sala reservada a **um** setor; `null` = disponível a todos |

Cada sala oferece **dois slots por dia**: `(sala, MORNING)` e `(sala, AFTERNOON)`. O slot é a
unidade de alocação do sistema.

### 3.2 Setor (`Sector`)
`id`, `name`, `coordinatorName`, `headcount` (total de funcionários do setor — dado de
contexto, ver §1).

### 3.3 Equipe (`Team`)
| Campo | Tipo | Regra |
|---|---|---|
| `id` | string | |
| `sectorId` | string | FK |
| `name` | string | |
| `size` | int | > 0 — número de pessoas |
| `shift` | enum | `MORNING` \| `AFTERNOON` \| `FULL_DAY` |
| `requiredResources` | enum[] | subconjunto dos recursos de sala |
| `requiresAccessibility` | bool | |
| `preferredFloor` | int? | 1..9, preferência (soft) |
| `priority` | int | 1 (mais alta) .. 5 (mais baixa) |

**Modelo de slot.** Um slot `(sala, turno)` recebe **no máximo uma equipe**. Uma equipe
`MORNING` ocupa o slot da manhã; uma `AFTERNOON`, o da tarde; uma `FULL_DAY` ocupa **os dois
slots** da sala.

Segue-se que uma sala pode hospedar duas equipes por dia (uma de manhã, outra à tarde), mas
nunca duas equipes ao mesmo tempo — nem quando a soma caberia na capacidade. Salas não são
compartilhadas dentro de um turno.

### 3.4 Restrição (`Constraint`)
Cada restrição tem `id`, `kind`, `severity` (`HARD` \| `SOFT`), `params` e `active`.

| `kind` | Alvo | Semântica | Severidade padrão | Avaliação |
|---|---|---|---|---|
| `MIN_CAPACITY` | equipe | `room.capacity >= team.size` | HARD (implícita, sempre ativa) | estática |
| `NO_TIME_CONFLICT` | slot | **um slot, uma equipe** — `FULL_DAY` ocupa os dois slots da sala | HARD (implícita, sempre ativa) | dinâmica |
| `REQUIRE_RESOURCE` | equipe | sala contém todos os recursos de `team.requiredResources` | HARD (implícita, sempre ativa) | estática |
| `REQUIRE_ACCESSIBILITY` | equipe | `room.accessible === true` quando `team.requiresAccessibility` | HARD (implícita, sempre ativa) | estática |
| `ALLOWED_FLOORS` | equipe | `room.floor ∈ params.floors` | HARD ou SOFT | estática |
| `ROOM_RESERVED` | sala | apenas equipes de `reservedForSectorId` | HARD | estática |
| `SECTOR_SEPARATION` | par de setores | dois setores não compartilham o mesmo andar | HARD | dinâmica |
| `TEAM_PROXIMITY` | par de equipes | mesmo andar, ou andares adjacentes | SOFT | dinâmica |
| `MAX_OCCUPANCY_RATIO` | global | `team.size / room.capacity <= params.ratio` (evita superlotação de conforto) | SOFT | estática |

A disponibilidade da sala (`available`) é filtro estático implícito, sempre ativo.

**Semântica de desligamento (D-28).** As restrições marcadas “implícita, sempre ativa”
nascem dos campos do domínio, não de uma linha de `Constraint`. Para elas, a linha
existe com o papel inverso: `active: false` **desliga** a exigência daquela equipe
(RF-04), e `active: true` é redundante. A leitura oposta — a exigência só existe se
houver linha — deixaria `requiredResources` e `requiresAccessibility` sem efeito
na maioria das equipes, o que aparenta proteção sem entregá-la.

Restrições `HARD` filtram candidatas (Artigo III). Restrições `SOFT` entram na função
objetivo como penalidade.

**Estática × dinâmica.** Uma restrição *estática* depende apenas do par `(equipe, sala)` e
pode ser pré-computada antes de qualquer decisão. Uma restrição *dinâmica* depende de onde as
demais equipes já foram alocadas e só pode ser avaliada durante a construção. A distinção não
é detalhe de implementação: ela determina o diagnóstico exibido ao usuário quando uma equipe
fica sem sala (RF-12).

## 4. Requisitos funcionais

### Cadastro e visualização
- **RF-01** O CG cadastra, edita, inativa e lista salas com todos os campos de 3.1.
- **RF-02** O CG visualiza a ocupação dos 9 andares em um mapa simplificado, com indicador
  visual por faixa de ocupação (vazio / subutilizado / adequado / cheio).
- **RF-03** O CS cadastra, edita e remove equipes do seu setor, e informa o headcount total.
- **RF-04** O CS e o CG cadastram restrições dos tipos listados em 3.4, podendo ativá-las
  e desativá-las sem excluí-las.
- **RF-05** O CG reserva uma sala a **um** setor (`reservedForSectorId`), restringindo o
  espaço de busca. Uma sala tem no máximo um setor reservado; `null` significa disponível a
  todos os setores. Reserva a múltiplos setores está fora de escopo (§7).

### Motor de alocação
- **RF-06** O CG dispara **Gerar Alocação Otimizada**. O sistema retorna uma proposta
  associando equipes a slots `(sala, turno)`, respeitando todas as restrições rígidas ativas.
  A proposta é a melhor entre `K` construções independentes (ver `02-technical-plan.md` §5).
- **RF-07** Cada linha da proposta exibe equipe, nº de pessoas, sala sugerida, capacidade,
  andar, turno e ocupação prevista (%).
- **RF-08** O sistema calcula e exibe a pontuação global da solução (0–100) e cada métrica
  componente separadamente.
- **RF-09** O sistema gera, sob demanda, uma alocação **baseline** (heurística ingênua
  *first-fit* na ordem de cadastro) representando a situação atual manual. O first-fit é
  também uma das `K` construções do portfólio e, pela regra de dominância na seleção, a
  solução otimizada nunca pontua abaixo dele **nem aloca menos equipes que ele** (AC-05).

### Explicabilidade
- **RF-10** Ao selecionar uma recomendação, o usuário vê: capacidade da sala, tamanho da
  equipe, ocupação prevista, verificação item a item de cada restrição aplicável, número de
  alternativas avaliadas, até as 3 melhores alternativas rejeitadas com seus scores, e uma
  frase-resumo do motivo da escolha. Cada verificação tem um de três estados:
  **atendida** (`PASS`), **não atendida** (`NOT_MET`) ou **não aplicável**
  (`NOT_APPLICABLE`). `NOT_MET` só existe para restrições `SOFT` — uma restrição rígida
  não atendida não produz alocação (Artigo III).
- **RF-11** A frase-resumo é derivada dos dados (qual componente do score decidiu), não um
  texto fixo. **Quando houver restrição flexível não atendida, a frase precisa mencioná-la:**
  uma justificativa que informa o que ganhou e omite o que foi sacrificado não é
  justificativa.

### Exceções
- **RF-12** Equipes não alocadas aparecem em uma área dedicada com: equipe, setor, tamanho,
  código do motivo, restrição não atendida, causa e encaminhamento sugerido. A tela distingue
  explicitamente os dois estados de infactibilidade:
  - `INFEASIBLE_FROM_START` — nenhuma sala do prédio jamais serviu a esta equipe, por
    restrição estática. O prédio não a comporta.
  - `EXHAUSTED_DURING_CONSTRUCTION` — havia salas compatíveis, mas todas foram ocupadas ou
    bloqueadas dinamicamente por outras equipes. A equipe perdeu a disputa por espaço.

  A distinção importa porque os encaminhamentos são diferentes: o primeiro caso pede
  mudança física ou divisão da equipe; o segundo, mudança de prioridade ou de restrição.
- **RF-13** O encaminhamento é computado: o sistema reexecuta a análise de viabilidade
  daquela equipe removendo uma restrição por vez e informa qual relaxamento a tornaria
  alocável (ex.: "desativar a restrição de andar 7–9 liberaria 4 salas compatíveis"). Se
  nenhum relaxamento resolver, sugere divisão da equipe indicando o tamanho máximo viável.

### Intervenção humana
- **RF-14** O CG aceita ou rejeita uma execução inteira.
- **RF-15** O CG sobrescreve manualmente a sala de uma equipe. O sistema revalida em tempo
  real via `POST /api/allocations/validate` e, se a nova sala violar restrição rígida, exibe
  alerta explícito exigindo justificativa — mas permite concluir (Artigo VI).
- **RF-16** Toda sobrescrita gera registro com autor, horário, sala anterior, sala nova,
  justificativa e flag de violação.
- **RF-17** O CG solicita nova otimização a partir do **estado corrente** — as alocações
  vigentes registradas em `CurrentAllocation`, acrescidas das sobrescritas aplicadas —,
  opcionalmente fixando ("pinando") alocações que não devem mudar. Uma alocação pinada nunca
  muda de sala em nenhuma das `K` construções (AC-10).

### Dashboard executivo
- **RF-18** Cards com os rótulos e denominadores abaixo. As três medidas de ocupação são
  distintas e não devem ser confundidas (definições em `02-technical-plan.md` §4):

  | Card | Grandeza | Observação |
  |---|---|---|
  | Ocupação do prédio | `buildingOccupancy` | pessoas-slot ÷ (capacidade das salas disponíveis × 2 turnos) |
  | Aproveitamento dos espaços em uso | `O` | pessoas ÷ capacidade, apenas nos slots ocupados |
  | Assentos ociosos | `idleSeats` | capacidade não usada **dentro** dos slots ocupados |
  | Pessoas alocadas | Σ `team.size` das equipes alocadas | denominador é Σ `team.size` de **todas** as equipes, nunca o `headcount` |
  | Equipes / pessoas não alocadas | contagem e soma de `unallocated[]` | |
  | Slots ocupados vs. disponíveis | contagem de slots | 2 slots por sala disponível |
  | Restrições rígidas violadas | `hardViolationCount` | esperado: 0 |
  | Restrições flexíveis não atendidas | `softViolations` | |

  O `headcount` do setor aparece como contexto na tela de setores, e **não é denominador de
  nenhum card** (§1).
- **RF-19** Gráfico de ocupação por andar (1–9) e mapa simplificado dos andares.
- **RF-20** Distribuição de salas por faixa de utilização.

### Comparação
- **RF-21** Tela comparando baseline (RF-09) e solução otimizada, lado a lado, com pelo
  menos: ocupação média, assentos ociosos, equipes sem sala, restrições violadas,
  pontuação global e variação percentual de cada indicador.

### Governança
- **RF-22** Toda execução persiste um `OptimizationRun` imutável conforme Artigo VII.
- **RF-23** Tela de auditoria lista execuções com filtro por usuário e período, e permite
  abrir o detalhe de uma execução com seus parâmetros, resultado e sobrescritas associadas.
- **RF-24** O detalhe da execução exibe o hash do snapshot de entrada, permitindo verificar
  que duas execuções partiram dos mesmos dados.

### Observabilidade
- **RF-25** Área **Monitoramento do Motor de Alocação** com: tempo da última otimização,
  p50 e p95 do tempo de execução, número total de execuções, taxa média de alocação,
  ocupação média, total de conflitos, total de intervenções manuais e contagem de erros.
- **RF-26** Série temporal das últimas 20 execuções (taxa de alocação e duração), para
  evidenciar degradação.

## 5. Regras de negócio

- **RN-01** Uma equipe ocupa no máximo uma sala por execução. Divisão de equipe está fora
  de escopo (aparece apenas como *sugestão* em RF-13).
- **RN-02** Uma sala pode receber até duas equipes por dia — uma no slot da manhã e outra no
  da tarde —, desde que nenhuma delas seja `FULL_DAY`.
- **RN-03** Um slot `(sala, turno)` recebe no máximo uma equipe. A ocupação do slot é o
  tamanho dessa única equipe e nunca excede a capacidade da sala.
- **RN-04** Prioridade 1 é atendida antes de prioridade 5 quando há disputa pela mesma sala.
- **RN-05** Sala `available: false` nunca é candidata.
- **RN-06** Sala com `reservedForSectorId` só aceita equipes daquele setor.

## 6. Critérios de aceitação

Cada critério é verificado por teste automatizado (rastreabilidade em `03-test-strategy.md`).

| ID | Critério | Como é medido |
|---|---|---|
| **AC-01** | Nenhum slot recebe mais pessoas que a capacidade da sala. | Invariante sobre 200 cenários gerados |
| **AC-02** | Nenhuma restrição rígida ativa é violada em nenhuma saída do motor. | Invariante sobre 200 cenários gerados |
| **AC-03** | 100% das alocações produzidas possuem `explanation` completa, com pelo menos uma alternativa avaliada registrada. | Validação de schema em todo resultado |
| **AC-04** | 100% das equipes não alocadas possuem código de motivo e encaminhamento sugerido não vazio. | Invariante sobre cenários infactíveis |
| **AC-05** | `J(otimizada) ≥ J(first-fit)` **e** `teamsAllocated(otimizada) ≥ teamsAllocated(first-fit)` em **100%** dos 50 cenários gerados — ambas garantidas por construção pela regra de dominância na seleção do portfólio. `O` da otimizada é ≥ à do first-fit em ≥ 90% dos cenários. | Regra rígida (`J`, `teamsAllocated`) + teste estatístico (`O`) |
| **AC-06** | O p95 do tempo de geração é < 3.000 ms para 100 equipes e 120 salas. | Benchmark determinístico no CI |
| **AC-07** | Mesma entrada, mesmos parâmetros e mesma seed produzem resultado idêntico (hash igual) em 10 execuções consecutivas. | Teste de determinismo |
| **AC-08** | 100% das execuções geram registro de auditoria com versão do motor, autor, parâmetros e hash de entrada; nenhum registro é alterável após criação. | Teste de integração da API |
| **AC-09** | Toda sobrescrita manual gera registro com valor anterior, valor novo, autor e justificativa. | Teste de integração da API |
| **AC-10** | Uma alocação pinada nunca muda de sala: em toda execução com `pinnedAllocations`, cada par pinado aparece intacto em `allocations`. | Invariante sobre cenários gerados |
| **AC-11** | 100% das alocações têm `summary` não vazio e coerente com `decidingFactor` — o fator citado na frase é o termo que efetivamente decidiu a escolha —, e toda alocação com restrição flexível `NOT_MET` a menciona na frase (D-27). | Invariante sobre cenários gerados |
| **AC-12** | A comparação devolve exatamente o mesmo conjunto de métricas para os dois runs, sem campo ausente ou nulo em um lado só. | Teste de integração da API |
| **AC-13** | As métricas de observabilidade (RF-25, RF-26) excluem runs de baseline. | Teste de integração da API |

## 7. Fora de escopo

Autenticação e autorização reais; multi-prédio; reservas recorrentes de calendário;
integração com sistemas corporativos; divisão automática de equipes; mobile nativo;
internacionalização; modelo de machine learning treinado; sala reservada a mais de um setor;
compartilhamento de sala por duas equipes no mesmo turno (§3.3); busca local sobre a solução
construída (ver `05-decisoes-arquiteturais.md`, D-03).

## 8. Cenário de demonstração

1. CG abre o dashboard e visualiza a ocupação dos 9 andares (baseline carregado).
2. CS de Tecnologia altera a Equipe "Desenvolvimento A" de 38 para 42 pessoas.
3. CG adiciona restrição `TEAM_PROXIMITY` entre Desenvolvimento A e B, e
   `SECTOR_SEPARATION` entre Jurídico e Comercial.
4. CG executa **Gerar Alocação Otimizada**.
5. Sistema apresenta a distribuição, a pontuação global e o tempo de execução.
6. CG clica em "Desenvolvimento A → Sala 704" e lê a justificativa com as alternativas
   descartadas.
7. Dashboard reflete os novos indicadores; tela de comparação mostra antes × depois.
8. CG abre a aba de exceções: a Equipe Delta (92 pessoas) não foi alocada — maior sala tem
   80 lugares — marcada como `INFEASIBLE_FROM_START`, com encaminhamento sugerido. Ao lado
   dela, equipes marcadas como `EXHAUSTED_DURING_CONSTRUCTION` evidenciam a diferença entre
   "o prédio não comporta" e "perdeu a disputa por espaço".
9. CG sobrescreve manualmente uma alocação e a intervenção aparece na auditoria.
10. Equipe demonstra a suíte de testes e o pipeline de CI.
