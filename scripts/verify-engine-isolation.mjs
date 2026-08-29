// Verificação contínua do Artigo I — o motor é uma função pura.
//
// A regra de lint da T-003 protege `src/engine/` contra imports de app/, lib/,
// next/* e Prisma. Mas uma regra de proteção que ninguém vê falhar é uma regra
// que pode ter sido afrouxada sem que nada acuse: basta alguém trocar "error"
// por "warn", restringir o glob `files`, ou remover um padrão do grupo, e o
// pipeline continua verde enquanto a proteção deixou de existir.
//
// Este script recria o arquivo de prova, confirma que o lint REPROVA, e falha
// se ele passar. É o Artigo I virando verificação contínua em vez de pontual.

import { execFileSync } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";

const ARQUIVO = "src/engine/__proof.ts";

// As cinco formas de burlar o isolamento. Cada linha precisa render um erro.
const PROVA = `// Arquivo gerado por scripts/verify-engine-isolation.mjs. Removido em seguida.
import { PrismaClient } from "@prisma/client";
import type { Room } from "@prisma/client";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { helper } from "../lib/prisma";
import type { Team } from "@/generated/prisma/client";

export const prova = { PrismaClient, redirect, prisma, helper };
export type Prova = [Room, Team];
`;

const IMPORTS_PROIBIDOS = 6;
const REGRA = "@typescript-eslint/no-restricted-imports";

// Chama o binário do ESLint pelo Node, e não por `npx`: no Windows o `npx.cmd`
// precisa de shell e o stdout não chega ao processo pai quando o lint falha —
// que é justamente o caso que este script precisa ler.
const ESLINT_BIN = "node_modules/eslint/bin/eslint.js";

function lint() {
  try {
    const saida = execFileSync(process.execPath, [ESLINT_BIN, ARQUIVO, "--format", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { passou: true, saida };
  } catch (erro) {
    return { passou: false, saida: String(erro.stdout ?? "") };
  }
}

let resultado;
try {
  writeFileSync(ARQUIVO, PROVA, "utf8");
  resultado = lint();
} finally {
  // O arquivo some mesmo se algo explodir no meio: ele nunca pode sobrar na
  // árvore de trabalho e quebrar o build seguinte.
  rmSync(ARQUIVO, { force: true });
}

if (resultado.passou) {
  console.error(
    [
      "FALHA: o lint ACEITOU imports proibidos dentro de src/engine/.",
      "",
      "A regra que traduz o Artigo I deixou de morder. Verifique em eslint.config.mjs:",
      "  - o bloco `files: [\"src/engine/**/*.ts\"]` ainda existe?",
      `  - a regra ${REGRA} ainda está como "error"?`,
      "  - os padrões de next/*, @prisma/*, @/generated/*, @/lib/* e ../* continuam no grupo?",
      "",
      "Não desative esta etapa para o build passar (Artigo X).",
    ].join("\n"),
  );
  process.exit(1);
}

const [relatorio] = JSON.parse(resultado.saida);
const mensagens = relatorio?.messages ?? [];
const doIsolamento = mensagens.filter((m) => m.ruleId === REGRA);

if (doIsolamento.length < IMPORTS_PROIBIDOS) {
  console.error(
    [
      `FALHA: esperava ${IMPORTS_PROIBIDOS} erros de ${REGRA}, obtive ${doIsolamento.length}.`,
      "Algum padrão saiu do grupo e um caminho de import ficou aberto.",
      "",
      ...mensagens.map((m) => `  linha ${m.line}: ${m.ruleId ?? "?"} — ${m.message}`),
    ].join("\n"),
  );
  process.exit(1);
}

console.log(
  `OK: o lint bloqueou os ${doIsolamento.length} imports proibidos em src/engine/ ` +
    "(pacote, import de tipo, next/*, alias, caminho relativo e client gerado).",
);
