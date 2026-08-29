# CLAUDE.md — SIGEC

Sistema Inteligente de Gestão e Otimização de Espaços Corporativos. Protótipo full stack,
prazo de 1 semana, desenvolvido sob Spec Driven Development.

## Leia antes de escrever código

A ordem importa. Estes documentos são a fonte da verdade — o código serve a eles, não o
contrário.

1. `specs/00-constitution.md` — regras invioláveis. **Sempre releia antes de mexer em
   `src/engine/`.**
2. `specs/01-specification.md` — requisitos (RF-xx), regras (RN-xx) e critérios de
   aceitação (AC-xx).
3. `specs/02-technical-plan.md` — arquitetura, modelo de dados, função objetivo, algoritmo,
   contratos de API.
4. `specs/03-test-strategy.md` — invariantes, testes metamórficos, rastreabilidade, CI.
5. `specs/04-tasks.md` — backlog. Trabalhe uma tarefa por vez, na ordem.
6. `specs/05-decisoes-arquiteturais.md` — por que cada decisão de projeto é o que é.
   Consulte antes de propor mudança de arquitetura: a alternativa que você está pensando
   provavelmente já foi descartada aqui, com motivo registrado.

Se uma instrução minha conflitar com a constituição, **aponte o conflito antes de
implementar**. Se um requisito estiver ambíguo, pergunte em vez de inventar — ou proponha
uma emenda à spec, que eu aprovo.

## Regras que mais quebram na prática

- `src/engine/**` é uma função pura: sem `fetch`, sem Prisma, sem `next/*`, sem
  `Math.random()`, sem `Date.now()`. Aleatoriedade vem de `engine/random.ts` com seed;
  tempo vem de `params.now`.
- O motor **não se cronometra**. A duração é medida na rota. `maxIterations` é o único
  critério de parada com efeito sobre a saída; `timeBudgetMs` é válvula de segurança, lida
  por `params.clock`, e só marca `budgetExceeded`.
- A unidade de alocação é o **slot** `(sala, turno)`, e um slot recebe **uma única equipe**.
  Capacidade sobrando não autoriza dividir o slot. `FULL_DAY` ocupa os dois slots da sala.
- `noUncheckedIndexedAccess` está ligado: todo acesso indexado é `T | undefined`. Trate o
  `undefined` explicitamente — `if (!slot) continue`, valor padrão na desestruturação, ou uma
  função auxiliar que lança com mensagem útil. **Não use `!` para calar o compilador**: isso
  devolve exatamente o risco que a flag existe para eliminar.
- Toda ordenação termina com desempate por `id` ascendente. Sem isso o determinismo cai e
  metade da suíte de testes perde o sentido.
- Restrição `HARD` filtra candidatas antes do score. Nunca vira penalidade. As estáticas são
  pré-computadas na Fase 0; as dinâmicas (`NO_TIME_CONFLICT`, `SECTOR_SEPARATION`) só na
  seleção — não tente pré-computá-las.
- Os pesos de `J` são constante de `engine/weights.ts`, não parâmetro de requisição. Mudar
  peso muda `ENGINE_VERSION`.
- Nenhuma alocação sai sem `explanation` preenchida. Valide contra o schema Zod antes de
  retornar. E nenhuma fase pode mover uma alocação depois de justificá-la — foi por isso que
  a busca local foi cortada (D-03).
- Nenhuma equipe some: ou está em `allocations`, ou em `unallocated` com motivo **e** estado
  de infactibilidade.
- A imutabilidade da auditoria são **triggers SQLite que vivem na migração**, não no
  `schema.prisma` (D-25). `prisma migrate reset` os recria, porque reaplica o SQL da
  migração — mas **regenerar as migrações a partir do schema os apaga silenciosamente**, e
  nada no schema denuncia a falta. Se precisar recriar migrações do zero, copie o bloco de
  triggers para a migração nova. O teste `immutability.test.ts › os seis triggers existem no
  banco` é a rede de segurança; se ele falhar, a auditoria está desprotegida.
- Nenhum script mantém `--passWithNoTests` depois que o primeiro teste real daquele projeto
  existe. A flag é andaime da T-002: enquanto ela estiver lá, um glob quebrado passa verde.
  As remoções estão como subitens em T-021 (`test:unit`), T-024 (`test:perf`) e T-038
  (`test:api`).
- Não afrouxe asserção de teste para o build passar. Se um teste falha, ou o código está
  errado, ou o teste está errado — e a segunda hipótese exige justificativa explícita.
  Se `test:unit` passar de 90 s, reduza o **corpus**, nunca as asserções.

## Comandos

```bash
npm run dev            # servidor de desenvolvimento
npm run lint
npm run typecheck      # tsc --noEmit
npm run test:unit      # motor: unitários, invariantes, metamórficos, baseline
npm run test:api       # integração
npm run test:perf      # benchmark p95
npm run build
npx prisma migrate dev
npx prisma db seed
```

## Definição de pronto (por tarefa)

1. Código implementado conforme a spec correspondente.
2. Testes da tarefa escritos e passando.
3. `npm run lint && npm run typecheck && npm run test:unit` verdes.
4. Nenhuma invariante ou relação metamórfica existente quebrada.
5. Caixa marcada em `specs/04-tasks.md`.
6. Commit em português, formato `tipo(escopo): descrição` — ex.:
   `feat(engine): construção gulosa com registro de alternativas`.

**Exceção — tarefas de andaime.** Os itens 2 e 3 não se aplicam a tarefas que criam a
infraestrutura de onde os próprios testes vão sair. Hoje isso vale para T-001 e T-002, que
**compartilham um único portão de conclusão**: só se cobra teste depois que existe algo com
que testar (D-21). Qualquer outra tarefa cumpre os seis itens.

## Estilo

- Português nas mensagens de usuário, comentários e commits; inglês nos identificadores de
  código.
- TypeScript strict, sem `any`. Prefira tipos derivados dos schemas Zod.
- Componentes de UI pequenos; a lógica de decisão fica no motor, nunca no componente.
- Comente apenas o não óbvio — especialmente as escolhas do algoritmo. Cada heurística no
  motor merece uma linha explicando *por que* ela existe.

## Ao terminar uma sessão

Diga qual tarefa foi concluída, quais testes rodaram, o que ficou pendente e qual é a
próxima tarefa do backlog.
