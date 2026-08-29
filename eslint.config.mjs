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

  // Desliga as regras de formatação que conflitariam com o Prettier.
  // Precisa ser o último item da lista.
  prettier,

  {
    ignores: ["node_modules/**", ".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts"],
  },
];

export default eslintConfig;
