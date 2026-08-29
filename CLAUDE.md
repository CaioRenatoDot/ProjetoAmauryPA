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

Se uma instrução minha conflitar com a constituição, **aponte o conflito antes de
implementar**. Se um requisito estiver ambíguo, pergunte em vez de inventar — ou proponha
uma emenda à spec, que eu aprovo.

## Regras que mais quebram na prática

- `src/engine/**` é uma função pura: sem `fetch`, sem Prisma, sem `next/*`, sem
  `Math.random()`, sem `Date.now()`. Aleatoriedade vem de `engine/random.ts` com seed;
  tempo vem de `params.now`.
- Toda ordenação termina com desempate por `id` ascendente. Sem isso o determinismo cai e
  metade da suíte de testes perde o sentido.
- Restrição `HARD` filtra candidatas antes do score. Nunca vira penalidade.
- Nenhuma alocação sai sem `explanation` preenchida. Valide contra o schema Zod antes de
  retornar.
- Nenhuma equipe some: ou está em `allocations`, ou em `unallocated` com motivo.
- Não afrouxe asserção de teste para o build passar. Se um teste falha, ou o código está
  errado, ou o teste está errado — e a segunda hipótese exige justificativa explícita.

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
