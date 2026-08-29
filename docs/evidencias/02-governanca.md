# Evidência — Governança e auditoria

Data: 2026-08-29 · Artigos VI e VII

---

## 1. A imutabilidade é do banco, não da camada de dados

O Prisma expõe `update` e `delete` em todo model. A promessa "a camada de dados só chama
`create`" é convenção, e convenção não é garantia: basta um script de correção rodado às
pressas para a trilha de auditoria mudar sem deixar rastro.

Quem recusa a operação é o **SQLite**, por trigger criado na migração inicial (D-25):

```
$ SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name

OptimizationRun_sem_delete
OptimizationRun_sem_update
Override_sem_delete
Override_sem_update
RunDecision_sem_delete
RunDecision_sem_update
```

Tentativas reais contra um registro de execução recém-criado:

```
run criado: cmteqy5kr0000jgu82f2qrcbg (score 72.14)

prisma.optimizationRun.update    BLOQUEADO — constraint do banco
prisma.optimizationRun.delete    BLOQUEADO — constraint do banco
$executeRawUnsafe UPDATE         BLOQUEADO — SQLITE_CONSTRAINT_TRIGGER:
                                 "Artigo VII: OptimizationRun e append-only; UPDATE proibido."
$executeRawUnsafe DELETE         BLOQUEADO — SQLITE_CONSTRAINT_TRIGGER:
                                 "Artigo VII: OptimizationRun e append-only; DELETE proibido."

score apos as tentativas: 72.14 (esperado 72.14)
```

A linha do `$executeRawUnsafe` é a que importa: **SQL cru não passa por lógica nenhuma do
Prisma Client**, e mesmo assim é recusado. A proteção vale para o Prisma Studio e para acesso
direto ao arquivo `.db`.

### O ponto cego, e a rede que o cobre

Os triggers vivem na **migração**, não no `schema.prisma`. Um `prisma migrate reset` os
recria — reaplica o SQL —, mas **regenerar as migrações a partir do schema os apagaria em
silêncio**, e nada no schema denunciaria a falta.

`tests/api/immutability.test.ts › os seis triggers existem no banco` consulta
`sqlite_master` e falha nomeando o que sumiu. Verificado: ao remover
`Override_sem_update` à mão, **3 testes falharam**, e o de existência apontou a causa exata.

## 2. A decisão humana não é bloqueada — é registrada

Artigo VI: o sistema recomenda, o Coordenador Geral decide. Uma sobrescrita que violaria
restrição rígida é **aceita**, marcada e devolvida com aviso.

Execução real do fluxo, sobre os dados de seed:

```
POST /api/runs/{id}/overrides
  Desenvolvimento A (38 pessoas): sala 809 → sala 901 (capacidade 5)

  status                     201        ← concluiu, não 4xx
  overridesHardConstraint    true
  aviso                      "Esta sobrescrita viola restrição rígida.
                              Foi registrada e marcada na auditoria."
  violação                   MIN_CAPACITY — 38 > 5
```

Na interface, o diálogo revalida em tempo real e destaca a violação em vermelho **antes** da
confirmação — mas nunca desabilita o botão por causa dela. O que trava o envio é a
**justificativa em branco**, não a conformidade. Bloquear por violação trocaria a decisão
humana pela da máquina.

```
tests/api/fluxo.test.ts › POST /api/runs/[id]/overrides — AC-09, Artigo VI
  ✓ grava origem, destino, autor e justificativa
  ✓ sobrescrita sem justificativa retorna 400
  ✓ VIOLANDO restrição rígida: marca, avisa e CONCLUI (Artigo VI)
```

## 3. Decisão é registro novo, nunca alteração

`decision` e `decidedAt` saíram de `OptimizationRun` e viraram a tabela `RunDecision`,
append-only como as demais (D-09). Uma regra de imutabilidade com exceção deixa de ser
testável como regra.

```
POST /runs/{id}/decision  (primeira)   → 201, CurrentAllocation passa a apontar para o run
POST /runs/{id}/decision  (segunda)    → 409 DECISAO_JA_REGISTRADA
```

## 4. Rastreabilidade da entrada

Cada execução grava o SHA-256 do snapshot normalizado — chaves em ordem alfabética, arrays
ordenados por `id`. Duas execuções com o mesmo hash partiram dos mesmos dados (RF-24).

```
tests/api/fluxo.test.ts › POST /api/optimize — AC-08
  ✓ cria exatamente um OptimizationRun com versão, hash e pesos
  ✓ a ROTA mede a duração; o motor não a devolve (D-02)
  ✓ o motor continua sem ler relógio: budgetExceeded falso e resultado reprodutível
  ✓ o inputHash é estável entre duas chamadas sobre os mesmos dados
  ✓ o inputHash MUDA quando o dado muda, e volta quando ele volta
```

O último é o que dá valor ao hash: um hash que não reage ao dado não prova nada. O teste
altera o tamanho de uma equipe, confirma que o hash muda, restaura, e confirma que ele volta.

Os **pesos de `J` são gravados na auditoria** mesmo sendo constante do motor (D-15) — sem
eles, um run antigo deixaria de ser interpretável depois de uma mudança de `ENGINE_VERSION`.

A tela `/auditoria` mostra hash, parâmetros, decisão e sobrescritas. **Não há botão de editar
nem de excluir**, e não é esquecimento: o banco recusaria.
