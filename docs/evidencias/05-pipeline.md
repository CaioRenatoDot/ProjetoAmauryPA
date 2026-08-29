# Evidência — Pipeline e disciplina de qualidade

Data: 2026-08-29 · Artigos I e X

---

## As etapas do pipeline

`.github/workflows/ci.yml`, nomeadas para serem lidas por quem nunca viu o projeto:

```
Baixar o código
Preparar Node 24
Instalar dependências                        npm ci
Gerar o Prisma Client                        npx prisma generate
Criar o banco do zero                        npx prisma migrate deploy
Popular o banco com os dados de demonstração npx prisma db seed
Lint
Typecheck
Isolamento do motor                          scripts/verify-engine-isolation.mjs
Testes unitários                             198 testes + indicadores de qualidade
Testes de API                                 34 testes
Benchmark de desempenho                        4 testes, p95
Build
```

O job roda **a partir de um clone limpo**: cria o banco do zero e popula. Nada assume estado
da máquina de quem desenvolve.

### Verificado num clone real

O repositório foi clonado num diretório temporário, sem `.env` e sem banco, e o pipeline
rodou comando a comando:

```
npm ci                OK
prisma generate       OK
migrate deploy        OK
db seed               OK — seed 20260101 · 110 salas · 85 equipes · 12 restrições
Lint                  OK
Typecheck             OK
Isolamento do motor   OK
Testes unitários      OK
Testes de API         OK
Build                 OK
```

O seed produziu **exatamente os mesmos números** da máquina de origem. Se o repositório não
levanta do clone, ele não levanta para ninguém.

## A etapa que verifica a própria proteção

O Artigo I diz que `src/engine/` é uma função pura. Uma regra de lint traduz isso. Mas uma
regra de proteção que ninguém viu falhar pode ter sido afrouxada sem que nada acuse — basta
trocar `"error"` por `"warn"` ou reduzir o glob de `files`.

A etapa **Isolamento do motor** recria um arquivo com seis importações proibidas, roda o lint
e **reprova o build se o lint as aceitar**:

```
$ node scripts/verify-engine-isolation.mjs
OK: o lint bloqueou os 6 imports proibidos em src/engine/
    (pacote, import de tipo, next/*, alias, caminho relativo e client gerado)
```

### As duas quebras deliberadas

Registradas em [`isolamento-do-motor.md`](isolamento-do-motor.md). As duas etapas protegem
coisas **diferentes**, e foi preciso quebrar de duas maneiras para ver as duas ficarem
vermelhas:

| Quebra | Lint | Typecheck | Isolamento |
|---|---|---|---|
| Código violador — `import type { Room } from "@prisma/client"` em `src/engine/` | **vermelho** | vermelho | verde |
| Regra afrouxada — `files` reduzido de `src/engine/**` para `src/engine/core/**` | verde | verde | **vermelho** |

A segunda é a perigosa: **todo o resto do pipeline fica verde**. Sem a etapa de isolamento, o
Artigo I teria deixado de ser verificado e nada acusaria — a proteção sumiria no commit, e a
próxima violação de verdade entraria sem resistência.

Uma terceira tentativa de afrouxamento — remover os padrões `@/generated` — **não** derrubou
a etapa, porque `**/generated/*` continuava cobrindo o caminho. A redundância dos padrões é
intencional.

## Disciplina que o projeto se impôs

**Nenhum script mantém `--passWithNoTests` depois que o primeiro teste real existe.** A flag
foi andaime da T-002 e saiu de cada script no momento em que o projeto correspondente ganhou
teste: `test:api` na T-004, `test:unit` na T-010/T-011, `test:perf` na T-024. Enquanto ela
está lá, um glob quebrado passa verde.

Os globs foram **verificados**, não presumidos: arquivos de teste temporários confirmaram que
cada projeto do Vitest coleta exatamente o que deve — o `unit` viu só o smoke e ignorou
`performance.test.ts`, provando que a exclusão do benchmark funciona.

**Nenhuma asserção foi afrouxada para o build passar** (Artigo X). Quando um teste falhou, ou
o código estava errado — foi o caso de MR-03, do `swapPairs`, da válvula de tempo e do seed —
ou o teste estava errado, e a correção do teste foi justificada. Dois casos do segundo tipo:
uma afirmação minha sobre ponto flutuante que era factualmente falsa, e um teste de pinagem
que reimplementava os filtros à mão e esquecia `ALLOWED_FLOORS`.

## Pendências que impedem o Artigo X de fechar

O pipeline foi validado **comando a comando localmente e num clone limpo**, mas nenhum job
rodou no servidor: o repositório ainda não tem remoto. Falta:

1. criar o repositório no GitHub e dar `push` do branch `main`;
2. conferir a aba Actions verde;
3. **proteger `main` exigindo o workflow** (Settings → Branches) — sem isso o pipeline é
   decorativo, porque nada impede um merge vermelho;
4. capturar a tela do PR bloqueado reproduzindo a quebra 2, que é a melhor evidência única do
   pipeline barrando uma mudança de verdade.
