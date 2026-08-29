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
                ".prisma",
                ".prisma/*",
                "prisma",
                "prisma/*",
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
                // O motor é plano (02-technical-plan.md §2): tudo que ele precisa
                // está ao lado dele, e um "../" já significa acoplamento.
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
    ignores: ["node_modules/**", ".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts"],
  },
];

export default eslintConfig;
