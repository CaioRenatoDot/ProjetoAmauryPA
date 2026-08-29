import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
// O PRNG canônico vive no motor (T-012). O seed o importa em vez de duplicar o
// algoritmo: se a implementação mudar, os dados de demonstração mudam junto.
import {
  intBetween as intBetweenCanonico,
  mulberry32,
  pick as pickCanonico,
} from "../src/engine/random";

// ---------------------------------------------------------------------------
// Seed determinístico do SIGEC — 02-technical-plan.md §8.
//
// Duas escolhas sustentam o determinismo:
//   1. PRNG semeado com 20260101, nunca Math.random();
//   2. IDs EXPLÍCITOS, nunca cuid(). Com cuid() cada execução do seed produziria
//      ids diferentes, e portanto `inputHash` diferente para o mesmo prédio — o
//      que quebraria a premissa "mesma entrada" de AC-07 e das comparações entre
//      versões do motor.
//
// O seed não é só volume: ele é projetado para que TODOS os reasonCode do
// diagnóstico (02-technical-plan.md §5, Fase 4) sejam alcançáveis. Um código de
// motivo que os dados de demonstração nunca produzem é um caminho de código sem
// evidência. Cada cenário está marcado com CENÁRIO <CÓDIGO> abaixo, e as
// pré-condições estruturais são verificadas por tests/api/seed-scenarios.test.ts.
// ---------------------------------------------------------------------------

const SEED = 20260101;

const rnd = mulberry32(SEED);

// Adaptadores de aridade: as funções canônicas recebem o Rng explicitamente
// (são puras e reutilizáveis); aqui o seed é único e fixo, então fica implícito.
const pick = <T>(arr: readonly T[]): T => pickCanonico(rnd, arr);
const intBetween = (min: number, max: number): number => intBetweenCanonico(rnd, min, max);

// ---------------------------------------------------------------------------
// Setores
// ---------------------------------------------------------------------------

const SETORES = [
  { id: "s-tec", name: "Tecnologia", coordinatorName: "Marina Alves", headcount: 1450 },
  { id: "s-rh", name: "Recursos Humanos", coordinatorName: "Paulo Rezende", headcount: 380 },
  { id: "s-fin", name: "Financeiro", coordinatorName: "Cláudia Nunes", headcount: 620 },
  { id: "s-jur", name: "Jurídico", coordinatorName: "Ricardo Sampaio", headcount: 240 },
  { id: "s-mkt", name: "Marketing", coordinatorName: "Beatriz Lima", headcount: 510 },
  { id: "s-com", name: "Comercial", coordinatorName: "Henrique Dias", headcount: 1320 },
  { id: "s-ope", name: "Operações", coordinatorName: "Sofia Martins", headcount: 1980 },
  {
    id: "s-ped",
    name: "Pesquisa e Desenvolvimento",
    coordinatorName: "André Kubo",
    headcount: 500,
  },
] as const;

// ---------------------------------------------------------------------------
// Salas — 110 no total: 8 de cenário + 102 de preenchimento.
//
// As salas de preenchimento respeitam limites que preservam, por construção, as
// pré-condições dos cenários de exceção. Cada limite está comentado com o
// cenário que ele protege.
// ---------------------------------------------------------------------------

type SalaSeed = {
  id: string;
  code: string;
  floor: number;
  capacity: number;
  type: string;
  resources: string[];
  accessible: boolean;
  available: boolean;
  reservedForSectorId: string | null;
};

const SALAS_CENARIO: SalaSeed[] = [
  // Maior sala do prédio. Nenhuma comporta a Equipe Delta (92).
  // CENÁRIO NO_ROOM_WITH_SUFFICIENT_CAPACITY
  {
    id: "r-101",
    code: "101",
    floor: 1,
    capacity: 80,
    type: "AUDITORIUM",
    resources: ["SOUND_SYSTEM", "PROJECTOR"],
    accessible: false,
    available: true,
    reservedForSectorId: null,
  },
  // As DUAS únicas salas do prédio com SOUND_SYSTEM + VIDEOCONF e capacidade ≥ 45,
  // e ambas no mesmo andar. Jurídico e Comercial disputam este andar sob
  // SECTOR_SEPARATION: quem chegar depois fica sem sala.
  // CENÁRIO BLOCKED_BY_SECTOR_SEPARATION
  {
    id: "r-602",
    code: "602",
    floor: 6,
    capacity: 50,
    type: "TRAINING",
    resources: ["SOUND_SYSTEM", "VIDEOCONF", "PROJECTOR"],
    accessible: true,
    available: true,
    reservedForSectorId: null,
  },
  {
    id: "r-604",
    code: "604",
    floor: 6,
    capacity: 48,
    type: "TRAINING",
    resources: ["SOUND_SYSTEM", "VIDEOCONF"],
    accessible: false,
    available: true,
    reservedForSectorId: null,
  },
  // Terceira sala do andar 6 com os dois recursos. Existe para que, depois de
  // Grandes Contas ocupar uma, ainda SOBRE sala livre no andar — sem ela o
  // Contencioso seria barrado por NO_TIME_CONFLICT (tudo ocupado) e o motivo
  // BLOCKED_BY_SECTOR_SEPARATION nunca seria emitido.
  {
    id: "r-606",
    code: "606",
    floor: 6,
    capacity: 52,
    type: "TRAINING",
    resources: ["SOUND_SYSTEM", "VIDEOCONF"],
    accessible: false,
    available: true,
    reservedForSectorId: null,
  },
  // Com a 101 e a 802, formam as TRÊS únicas salas de capacidade ≥ 60. Cinco
  // equipes FULL_DAY de 60 a 64 pessoas disputam as três.
  // CENÁRIO ALL_CANDIDATES_OCCUPIED_IN_SHIFT
  {
    id: "r-705",
    code: "705",
    floor: 7,
    capacity: 72,
    type: "MEETING",
    resources: ["PROJECTOR", "VIDEOCONF", "WHITEBOARD"],
    accessible: false,
    available: true,
    reservedForSectorId: null,
  },
  {
    id: "r-802",
    code: "802",
    floor: 8,
    capacity: 64,
    type: "COLLAB",
    resources: ["PROJECTOR", "WHITEBOARD"],
    accessible: false,
    available: true,
    reservedForSectorId: null,
  },
  // Únicas salas com LAB_BENCH + HIGH_POWER e capacidade ≥ 25 — e reservadas a P&D.
  // CENÁRIO BLOCKED_BY_SECTOR_RESERVATION
  {
    id: "r-305",
    code: "305",
    floor: 3,
    capacity: 30,
    type: "LAB",
    resources: ["LAB_BENCH", "HIGH_POWER"],
    accessible: true,
    available: true,
    reservedForSectorId: "s-ped",
  },
  {
    id: "r-306",
    code: "306",
    floor: 3,
    capacity: 26,
    type: "LAB",
    resources: ["LAB_BENCH", "HIGH_POWER", "WHITEBOARD"],
    accessible: false,
    available: true,
    reservedForSectorId: "s-ped",
  },
  // Terceira sala reservada (RN-06), no andar 9.
  {
    id: "r-903",
    code: "903",
    floor: 9,
    capacity: 24,
    type: "MEETING",
    resources: ["VIDEOCONF"],
    accessible: true,
    available: true,
    reservedForSectorId: "s-tec",
  },
];

const TIPOS_SALA = ["MEETING", "TRAINING", "PROJECT", "COLLAB", "LAB"] as const;

function recursosPara(tipo: string, capacidade: number, andar: number): string[] {
  const r: string[] = [];
  if (tipo === "LAB") {
    r.push("LAB_BENCH");
    // LAB_BENCH + HIGH_POWER só coexistem acima de 20 nas salas reservadas a P&D,
    // senão a Prototipagem Marketing acharia alternativa e o cenário se perderia.
    if (capacidade <= 20 && rnd() < 0.6) r.push("HIGH_POWER");
  }
  if (rnd() < 0.55) r.push("PROJECTOR");
  if (rnd() < 0.4) r.push("WHITEBOARD");
  // VIDEOCONF + SOUND_SYSTEM juntos só até 40, para preservar a exclusividade do
  // andar 6 no cenário de separação de setores.
  const podeSom = capacidade <= 40 || andar === 6;
  if (rnd() < 0.35) r.push("VIDEOCONF");
  if (podeSom && rnd() < 0.2 && !r.includes("LAB_BENCH")) r.push("SOUND_SYSTEM");
  if (r.includes("VIDEOCONF") && r.includes("SOUND_SYSTEM") && capacidade > 40) {
    r.splice(r.indexOf("SOUND_SYSTEM"), 1);
  }
  // Nenhuma sala reúne LAB_BENCH + HIGH_POWER + SOUND_SYSTEM.
  // CENÁRIO NO_ROOM_WITH_REQUIRED_RESOURCES
  if (r.includes("LAB_BENCH") && r.includes("HIGH_POWER") && r.includes("SOUND_SYSTEM")) {
    r.splice(r.indexOf("SOUND_SYSTEM"), 1);
  }
  return r;
}

function gerarSalas(): SalaSeed[] {
  const salas = [...SALAS_CENARIO];
  const usados = new Set(salas.map((s) => s.code));

  // Distribui em rodadas por andar até fechar exatamente 110 salas. As rodadas
  // existem porque alguns códigos colidem com as salas de cenário e são pulados —
  // um laço de contagem fixa por andar entregaria menos que 110.
  for (let n = 1; salas.length < 110; n++) {
    for (let andar = 1; andar <= 9 && salas.length < 110; andar++) {
      // O andar 9 é o menor do prédio, com 10 salas.
      if (andar === 9 && n > 11) continue;
      const code = `${andar}${String(n).padStart(2, "0")}`;
      if (usados.has(code)) continue;
      usados.add(code);

      // Andar 9 nunca passa de 30 lugares: é o que torna a restrição de andar
      // impossível de satisfazer para uma equipe de 40.
      // CENÁRIO FLOOR_RESTRICTION_TOO_NARROW
      const teto = andar === 9 ? 30 : 56;
      const capacity = rnd() < 0.55 ? intBetween(4, 20) : intBetween(21, teto);
      const type = pick(TIPOS_SALA);

      salas.push({
        id: `r-${code}`,
        code,
        floor: andar,
        capacity,
        type,
        resources: recursosPara(type, capacity, andar),
        // Nenhuma sala acessível chega a 60 lugares — é o que deixa a equipe de
        // 65 pessoas com exigência de acessibilidade sem nenhuma opção.
        // CENÁRIO NO_ACCESSIBLE_ROOM
        accessible: capacity < 60 && rnd() < 0.35,
        available: true,
        reservedForSectorId: null,
      });
    }
  }
  // Exatamente 5 salas em manutenção, escolhidas pelo PRNG entre as de
  // preenchimento. Antes isso era um sorteio por sala com 6% de chance, o que
  // NÃO garantia o número: acrescentar uma sala de cenário mudava a sequência e
  // o total caía para 4. Um dado de demonstração que a especificação fixa em 5
  // precisa sair 5 sempre.
  const preenchimento = salas.filter((s) => !SALAS_CENARIO.some((c) => c.id === s.id));
  const escolhidas = new Set<string>();
  while (escolhidas.size < 5 && escolhidas.size < preenchimento.length) {
    escolhidas.add(pick(preenchimento).id);
  }
  for (const sala of salas) {
    if (escolhidas.has(sala.id)) sala.available = false;
  }

  return salas;
}

// ---------------------------------------------------------------------------
// Equipes — 85 no total.
// ---------------------------------------------------------------------------

type EquipeSeed = {
  id: string;
  sectorId: string;
  name: string;
  size: number;
  shift: string;
  requiredResources: string[];
  requiresAccessibility: boolean;
  preferredFloor: number | null;
  priority: number;
};

const EQUIPES_CENARIO: EquipeSeed[] = [
  {
    id: "t-delta",
    sectorId: "s-ope",
    name: "Delta",
    size: 92,
    shift: "FULL_DAY",
    requiredResources: [],
    requiresAccessibility: false,
    preferredFloor: null,
    priority: 2,
  },
  {
    id: "t-instrumentacao",
    sectorId: "s-ped",
    name: "Instrumentação Crítica",
    size: 12,
    shift: "FULL_DAY",
    requiredResources: ["LAB_BENCH", "HIGH_POWER", "SOUND_SYSTEM"],
    requiresAccessibility: false,
    preferredFloor: 3,
    priority: 2,
  },
  {
    id: "t-inclusao",
    sectorId: "s-rh",
    name: "Inclusão Corporativa",
    size: 65,
    shift: "FULL_DAY",
    requiredResources: [],
    requiresAccessibility: true,
    preferredFloor: null,
    priority: 1,
  },
  {
    id: "t-auditoria",
    sectorId: "s-jur",
    name: "Auditoria Regulatória",
    size: 40,
    shift: "FULL_DAY",
    requiredResources: [],
    requiresAccessibility: false,
    preferredFloor: 9,
    priority: 2,
  },
  {
    id: "t-prototipagem",
    sectorId: "s-mkt",
    name: "Prototipagem Marketing",
    size: 25,
    shift: "FULL_DAY",
    requiredResources: ["LAB_BENCH", "HIGH_POWER"],
    requiresAccessibility: false,
    preferredFloor: 3,
    priority: 3,
  },
  {
    id: "t-contencioso",
    sectorId: "s-jur",
    name: "Contencioso Estratégico",
    size: 45,
    shift: "FULL_DAY",
    requiredResources: ["SOUND_SYSTEM", "VIDEOCONF"],
    requiresAccessibility: false,
    preferredFloor: 6,
    priority: 1,
  },
  {
    id: "t-grandes-contas",
    sectorId: "s-com",
    name: "Grandes Contas",
    size: 46,
    shift: "FULL_DAY",
    requiredResources: ["SOUND_SYSTEM", "VIDEOCONF"],
    requiresAccessibility: false,
    preferredFloor: 6,
    priority: 1,
  },
  // Equipes do roteiro de demonstração (01-specification.md §8).
  {
    id: "t-dev-a",
    sectorId: "s-tec",
    name: "Desenvolvimento A",
    size: 38,
    shift: "FULL_DAY",
    requiredResources: ["PROJECTOR", "VIDEOCONF"],
    requiresAccessibility: false,
    preferredFloor: 7,
    priority: 1,
  },
  {
    id: "t-dev-b",
    sectorId: "s-tec",
    name: "Desenvolvimento B",
    size: 30,
    shift: "FULL_DAY",
    requiredResources: ["PROJECTOR"],
    requiresAccessibility: false,
    preferredFloor: 7,
    priority: 1,
  },
];

// Cinco equipes FULL_DAY de 60 a 64 pessoas para três salas de capacidade ≥ 60.
// Pelo princípio da casa dos pombos, ao menos duas ficam de fora — e como as
// salas EXISTEM, o filtro estático de capacidade passa e o motivo é dinâmico.
// CENÁRIO ALL_CANDIDATES_OCCUPIED_IN_SHIFT
const EQUIPES_DISPUTA: EquipeSeed[] = [60, 61, 62, 63, 64].map((size, i) => ({
  id: `t-disputa-${i + 1}`,
  sectorId: ["s-ope", "s-com", "s-tec", "s-fin", "s-ope"][i] ?? "s-ope",
  name: `Convenção Regional ${i + 1}`,
  size,
  shift: "FULL_DAY",
  requiredResources: [],
  requiresAccessibility: false,
  preferredFloor: null,
  priority: 1,
}));

const NOMES_BASE = [
  "Plataforma",
  "Integrações",
  "Suporte",
  "Analytics",
  "Onboarding",
  "Tesouraria",
  "Contratos",
  "Campanhas",
  "Pré-venda",
  "Logística",
  "Qualidade",
  "Infraestrutura",
  "Atendimento",
  "Planejamento",
  "Governança",
] as const;

const TURNOS = ["MORNING", "AFTERNOON", "FULL_DAY"] as const;

function gerarEquipes(): EquipeSeed[] {
  const equipes = [...EQUIPES_CENARIO, ...EQUIPES_DISPUTA];
  let n = 1;
  while (equipes.length < 85) {
    const setor = pick(SETORES);
    // Nenhuma equipe de preenchimento chega a 60: as salas grandes ficam para a
    // disputa desenhada acima.
    const size = rnd() < 0.6 ? intBetween(4, 24) : intBetween(25, 55);
    const requiredResources: string[] = [];
    if (rnd() < 0.35) requiredResources.push("PROJECTOR");
    if (rnd() < 0.2) requiredResources.push("VIDEOCONF");
    if (rnd() < 0.1) requiredResources.push("WHITEBOARD");

    equipes.push({
      id: `t-${String(n).padStart(3, "0")}`,
      sectorId: setor.id,
      name: `${pick(NOMES_BASE)} ${setor.name.split(" ")[0]} ${n}`,
      size,
      shift: pick(TURNOS),
      requiredResources,
      requiresAccessibility: rnd() < 0.12,
      preferredFloor: rnd() < 0.5 ? intBetween(1, 9) : null,
      priority: intBetween(1, 5),
    });
    n++;
  }
  return equipes;
}

// As 12 restrições cobrindo os 9 `kind` de 01-specification.md §3.4.
//
// Repare no papel das linhas REQUIRE_RESOURCE e REQUIRE_ACCESSIBILITY: depois de
// D-28 elas são DESLIGAMENTOS, não origens. A exigência nasce dos campos da
// equipe e vale sempre; a linha com `active: false` é o coordenador abrindo mão
// dela para uma equipe específica (RF-04). Uma linha com `active: true` seria
// redundante — e foi por isso que a leitura antiga deixava 43 equipes sem
// proteção nenhuma.
//
// As formas de `params` são formalizadas em Zod na T-011.
function gerarRestricoes(equipes: EquipeSeed[]) {
  const comRecurso = equipes.find((t) => t.id.startsWith("t-0") && t.requiredResources.length > 0);
  const comAcessibilidade = equipes.find((t) => t.id.startsWith("t-0") && t.requiresAccessibility);
  const paresProximidade = equipes.filter((t) => t.id.startsWith("t-0")).slice(0, 2);

  return [
    { id: "c-01", kind: "MIN_CAPACITY", severity: "HARD", params: {}, active: true },
    { id: "c-02", kind: "NO_TIME_CONFLICT", severity: "HARD", params: {}, active: true },
    { id: "c-03", kind: "ROOM_RESERVED", severity: "HARD", params: {}, active: true },
    // Desligamento: o coordenador abriu mão da exigência de recurso desta equipe.
    {
      id: "c-04",
      kind: "REQUIRE_RESOURCE",
      severity: "HARD",
      params: { teamId: comRecurso?.id ?? "t-001" },
      active: false,
    },
    // Desligamento de acessibilidade. Existe para demonstrar RF-04 — e para
    // deixar registrado que abrir mão de acessibilidade é DECISÃO EXPLÍCITA de
    // alguém, com nome na auditoria, nunca um esquecimento de cadastro.
    {
      id: "c-05",
      kind: "REQUIRE_ACCESSIBILITY",
      severity: "HARD",
      params: { teamId: comAcessibilidade?.id ?? "t-002" },
      active: false,
    },
    {
      id: "c-06",
      kind: "ALLOWED_FLOORS",
      severity: "HARD",
      params: { teamId: "t-auditoria", floors: [9] },
      active: true,
    },
    {
      id: "c-07",
      kind: "ALLOWED_FLOORS",
      severity: "SOFT",
      params: { teamId: "t-dev-a", floors: [7, 8, 9] },
      active: true,
    },
    {
      id: "c-08",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      params: { sectorIds: ["s-jur", "s-com"] },
      active: true,
    },
    {
      id: "c-09",
      kind: "TEAM_PROXIMITY",
      severity: "SOFT",
      params: { teamIds: ["t-dev-a", "t-dev-b"] },
      active: true,
    },
    {
      id: "c-10",
      kind: "TEAM_PROXIMITY",
      severity: "SOFT",
      params: { teamIds: ["t-contencioso", "t-auditoria"] },
      active: true,
    },
    {
      id: "c-11",
      kind: "TEAM_PROXIMITY",
      severity: "SOFT",
      params: {
        teamIds: [paresProximidade[0]?.id ?? "t-001", paresProximidade[1]?.id ?? "t-002"],
      },
      active: true,
    },
    {
      id: "c-12",
      kind: "MAX_OCCUPANCY_RATIO",
      severity: "SOFT",
      params: { ratio: 0.95 },
      active: true,
    },
  ];
}

// ---------------------------------------------------------------------------

async function main() {
  const adapter = new PrismaBetterSqlite3({
    url: process.env["DATABASE_URL"] ?? "file:./prisma/dev.db",
  });
  const prisma = new PrismaClient({ adapter });

  // Só as tabelas de domínio são limpas. OptimizationRun, RunDecision e Override
  // são append-only por trigger (D-25): o histórico de execuções sobrevive a um
  // reseed, e isso é intencional. Para zerar tudo, use `prisma migrate reset`.
  await prisma.team.deleteMany();
  await prisma.constraint.deleteMany();
  await prisma.room.deleteMany();
  await prisma.sector.deleteMany();

  await prisma.sector.createMany({ data: SETORES.map((s) => ({ ...s })) });

  const salas = gerarSalas();
  await prisma.room.createMany({
    data: salas.map((s) => ({ ...s, resources: JSON.stringify(s.resources) })),
  });

  const equipes = gerarEquipes();
  await prisma.team.createMany({
    data: equipes.map((t) => ({
      ...t,
      requiredResources: JSON.stringify(t.requiredResources),
    })),
  });

  const restricoes = gerarRestricoes(equipes);
  await prisma.constraint.createMany({
    data: restricoes.map((c) => ({ ...c, params: JSON.stringify(c.params) })),
  });

  const pessoas = equipes.reduce((acc, t) => acc + t.size, 0);
  const assentos = salas.filter((s) => s.available).reduce((acc, s) => acc + s.capacity, 0);
  console.log(
    [
      `seed ${SEED}`,
      `${SETORES.length} setores`,
      `${salas.length} salas (${salas.filter((s) => s.available).length} disponíveis, ${assentos} assentos)`,
      `${equipes.length} equipes (${pessoas} pessoas)`,
      `${restricoes.length} restrições`,
    ].join(" · "),
  );

  await prisma.$disconnect();
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
