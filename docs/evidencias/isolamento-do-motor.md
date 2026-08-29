# Evidência — o pipeline reprova o que promete reprovar

Data: 2026-08-29 · Tarefa: T-006 · Artigos I e X

Um pipeline que ninguém viu falhar é um pipeline que talvez não verifique nada. Este
documento registra as duas quebras deliberadas feitas em um branch descartável
(`prova/quebra-isolamento`, excluído depois da verificação) e o que cada uma produziu.

As duas etapas do CI protegem coisas **diferentes**, e foi preciso quebrar o isolamento de
duas maneiras distintas para ver as duas ficarem vermelhas. Isso não é redundância: é o que
mostra que a segunda etapa não é decorativa.

---

## Quebra 1 — código que viola o Artigo I

Um arquivo novo em `src/engine/` reaproveitando o tipo `Room` gerado pelo Prisma. É a
violação mais provável na prática, porque parece economia de código:

```ts
// src/engine/allocation-cache.ts
import type { Room } from "@prisma/client";
```

**Resultado do pipeline:**

| Etapa               | Resultado           |
| ------------------- | ------------------- |
| Lint                | **FALHOU (exit 1)** |
| Typecheck           | FALHOU (exit 2)     |
| Isolamento do motor | OK                  |

```
src/engine/allocation-cache.ts
  3:1  error  '@prisma/client' import is restricted from being used by a pattern.
             Artigo I: src/engine/ é uma função pura — sem next/*, sem Prisma, sem app/,
             lib/ ou components/. Isso vale também para `import type`: reaproveitar tipo
             gerado pelo Prisma acopla o motor ao schema do banco. Defina o tipo em
             engine/types.ts e converta na fronteira (lib/mappers.ts, T-030)
             @typescript-eslint/no-restricted-imports
✖ 1 problem (1 error, 0 warnings)
```

A etapa **Isolamento do motor passou**, e está correto que tenha passado: ela não verifica
se o código obedece à regra — verifica se a regra ainda existe. Quem pega código violador é
o Lint.

## Quebra 2 — a regra afrouxada em silêncio

O caso perigoso: nenhum código violador, apenas o escopo da regra reduzido em
`eslint.config.mjs`, com mensagem de commit plausível ("restringe regra ao núcleo do motor"):

```diff
- files: ["src/engine/**/*.ts", "src/engine/**/*.tsx"],
+ files: ["src/engine/core/**/*.ts"],
```

**Resultado do pipeline:**

| Etapa                   | Resultado           |
| ----------------------- | ------------------- |
| Lint                    | OK                  |
| Typecheck               | OK                  |
| **Isolamento do motor** | **FALHOU (exit 1)** |
| Testes de API           | OK                  |

```
FALHA: o lint ACEITOU imports proibidos dentro de src/engine/.

A regra que traduz o Artigo I deixou de morder. Verifique em eslint.config.mjs:
  - o bloco `files: ["src/engine/**/*.ts"]` ainda existe?
  - a regra @typescript-eslint/no-restricted-imports ainda está como "error"?
  - os padrões de next/*, @prisma/*, @/generated/*, @/lib/* e ../* continuam no grupo?

Não desative esta etapa para o build passar (Artigo X).
```

**Todo o resto do pipeline ficou verde.** Sem esta etapa, o Artigo I teria deixado de ser
verificado e nada no build acusaria — a proteção sumiria no commit, e a próxima violação de
verdade entraria sem resistência.

Uma tentativa anterior de afrouxamento — remover os padrões `@/generated` e
`@/generated/*` — **não** derrubou a etapa, porque `**/generated` e `**/generated/*`
continuavam cobrindo o mesmo caminho. A redundância dos padrões é intencional.

---

## O que ainda falta

Os transcritos acima são execuções **locais** dos mesmos comandos que o workflow roda, na
mesma ordem. A captura de tela da aba **Actions** com o job vermelho depende de um remoto no
GitHub, que este repositório ainda não tem. Ver a pendência registrada em T-006.
