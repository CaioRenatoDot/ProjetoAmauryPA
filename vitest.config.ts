import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Três projetos, um por script de teste (03-test-strategy.md §2 e §10):
//   unit — motor: unitários, invariantes, metamórficos e baseline
//   api  — integração das rotas
//   perf — benchmark p95 (AC-06), isolado porque exige thread única
//
// `test:unit` exclui explicitamente o benchmark: ele mede tempo e não deve
// disputar CPU com o resto da suíte, nem inflar o orçamento de 90 s (D-17).
// O alias @/ do tsconfig precisa ser repetido aqui: o Vitest resolve módulos
// por conta própria e não lê os paths do TypeScript. Sem isto, as rotas do
// App Router falham a importação dentro dos testes.
const raiz = fileURLToPath(new URL("./src", import.meta.url));
const resolve = { alias: { "@": raiz } };

export default defineConfig({
  resolve: { alias: { "@": raiz } },
  test: {
    projects: [
      {
        resolve,
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/engine/**/*.test.ts"],
          exclude: ["tests/engine/performance.test.ts"],
        },
      },
      {
        resolve,
        test: {
          name: "api",
          environment: "node",
          include: ["tests/api/**/*.test.ts"],
        },
      },
      {
        resolve,
        test: {
          name: "perf",
          environment: "node",
          include: ["tests/engine/performance.test.ts"],
          // Thread única reduz a variância do p95 no runner compartilhado do CI
          // (03-test-strategy.md §7). O Vitest 4 substituiu
          // `poolOptions.threads.singleThread` por `maxWorkers` + `fileParallelism`.
          pool: "threads",
          maxWorkers: 1,
          fileParallelism: false,
        },
      },
    ],
  },
});
