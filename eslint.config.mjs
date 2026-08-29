import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";
import prettier from "eslint-config-prettier";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),

  // Artigo XI e CLAUDE.md: TypeScript strict, sem `any`.
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },

  // Artigo I — o motor é uma função pura. Esta é a tradução executável do artigo:
  // src/engine/ não conhece HTTP, banco, React nem framework.
  //
  // Os grupos cobrem três formas de burlar a regra:
  //   1. pelo alias      — "@/lib/prisma"
  //   2. pelo caminho    — "../lib/prisma", "../../app/api/rotas"
  //   3. pelo tipo       — `import type { Room } from "@prisma/client"`
  //
  // A terceira é a mais provável: reaproveitar tipos gerados pelo Prisma parece
  // inofensivo, mas acopla o motor ao schema do banco — que é exatamente o que o
  // artigo proíbe. Por isso usamos a variante do typescript-eslint com
  // `allowTypeImports` no padrão (false), e não a regra do core.
  {
    files: ["src/engine/**/*.ts", "src/engine/**/*.tsx"],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                // Framework
                "next",
                "next/*",
                // Banco de dados
                "@prisma/client",
                "@prisma/client/*",
                "@prisma/*",
                ".prisma",
                ".prisma/*",
                "prisma",
                "prisma/*",
                // O Prisma 7 gera o client como código-fonte em src/generated/prisma.
                // Sem estes padrões, o caminho mais tentador de todos ficaria aberto:
                // `import type { Room } from "@/generated/prisma"`.
                "@/generated",
                "@/generated/*",
                "**/generated",
                "**/generated/*",
                // Camadas da aplicação, por alias
                "@/app",
                "@/app/*",
                "@/lib",
                "@/lib/*",
                "@/components",
                "@/components/*",
                // Camadas da aplicação, por caminho relativo
                "**/app",
                "**/app/*",
                "**/lib",
                "**/lib/*",
                "**/components",
                "**/components/*",
                // Qualquer saída do diretório do motor por caminho relativo.
                //
                // O padrão é deliberadamente amplo: não lista alvos, barra toda
                // subida de diretório. A premissa é que o motor é PLANO
                // (02-technical-plan.md §2) — types, scoring, greedy, portfolio e
                // diagnose vivem lado a lado, então nenhum import interno legítimo
                // precisa de "../". Sob essa premissa, "../" só pode significar
                // acoplamento com o resto da aplicação, e barrar tudo é mais seguro
                // que enumerar alvos e esquecer um.
                //
                // Se um dia src/engine/ ganhar subpastas, um "../types" interno
                // passa a ser legítimo e vai bater aqui. A correção nesse dia é
                // TROCAR estes dois padrões por alvos nomeados
                // ("../lib/*", "../app/*", "../components/*", ...).
                // Nunca é adicionar eslint-disable: a linha desativada some do
                // radar e leva o Artigo I junto.
                "../*",
                "../**",
              ],
              message:
                "Artigo I: src/engine/ é uma função pura — sem next/*, sem Prisma, sem app/, lib/ ou components/. Isso vale também para `import type`: reaproveitar tipo gerado pelo Prisma acopla o motor ao schema do banco. Defina o tipo em engine/types.ts e converta na fronteira (lib/mappers.ts, T-030).",
            },
          ],
        },
      ],
    },
  },

  // Desliga as regras de formatação que conflitariam com o Prettier.
  // Precisa ser o último item da lista.
  prettier,

  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "coverage/**",
      "src/generated/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
