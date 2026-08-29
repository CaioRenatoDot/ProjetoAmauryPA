"use client";

import { CircleAlert, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Selo, TituloPagina } from "@/components/layout-comum";
import { api } from "@/lib/perfil";

// T-047 — passo 3 do roteiro. Lista as restrições e liga/desliga sem excluir
// (RF-04).
//
// O toggle não é detalhe de CRUD: para as quatro restrições implícitas (D-28),
// desligar é a ÚNICA forma de dispensar a exigência de uma equipe. A tela
// precisa dizer isso, senão o coordenador lê "inativa" como "não configurada".

interface Restricao {
  id: string;
  kind: string;
  severity: string;
  active: boolean;
  params: string;
}

const IMPLICITAS = [
  "MIN_CAPACITY",
  "NO_TIME_CONFLICT",
  "REQUIRE_RESOURCE",
  "REQUIRE_ACCESSIBILITY",
];

const DESCRICAO: Record<string, string> = {
  MIN_CAPACITY: "a sala precisa comportar a equipe",
  NO_TIME_CONFLICT: "um slot (sala, turno) recebe uma única equipe",
  REQUIRE_RESOURCE: "a sala precisa ter os recursos que a equipe exige",
  REQUIRE_ACCESSIBILITY: "a sala precisa ser acessível quando a equipe exige",
  ALLOWED_FLOORS: "a equipe só pode ficar nos andares listados",
  ROOM_RESERVED: "sala reservada só aceita equipes do setor dono",
  SECTOR_SEPARATION: "dois setores não compartilham o mesmo andar",
  TEAM_PROXIMITY: "duas equipes no mesmo andar ou em andares adjacentes",
  MAX_OCCUPANCY_RATIO: "evita superlotação de conforto",
};

export default function RestricoesPage() {
  const [restricoes, setRestricoes] = useState<Restricao[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    void api<{ constraints: Restricao[] }>("/api/constraints").then((r) =>
      setRestricoes(r.constraints),
    );
  }, []);

  async function alternar(c: Restricao) {
    try {
      const r = await api<{ constraint: Restricao }>("/api/constraints", {
        method: "PATCH",
        body: JSON.stringify({ id: c.id, active: !c.active }),
      });
      setRestricoes((atual) => atual.map((x) => (x.id === r.constraint.id ? r.constraint : x)));
      setAviso(
        `${c.kind} ${r.constraint.active ? "ativada" : "desativada"}. ` +
          "Gere uma nova proposta em Alocação para ver o efeito.",
      );
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao alternar.");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <TituloPagina
        icone={SlidersHorizontal}
        titulo="Restrições"
        descricao={`${restricoes.filter((c) => c.active).length} ativa(s) de ${restricoes.length}. Rígidas filtram candidatas; flexíveis entram na pontuação como penalidade.`}
      />

      {erro !== null && (
        <Alert variant="destructive">
          <CircleAlert className="size-4" aria-hidden />
          <AlertTitle>Erro</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      {aviso !== null && (
        <Alert>
          <AlertDescription>{aviso}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Restrições cadastradas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {restricoes.map((c) => {
            const implicita = IMPLICITAS.includes(c.kind);
            return (
              <div
                key={c.id}
                className={`bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm transition-colors ${c.active ? "" : "opacity-70"}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium">{c.kind}</span>
                    <Selo
                      tom={c.severity === "HARD" ? "risco" : "info"}
                      icone={c.severity === "HARD" ? ShieldAlert : undefined}
                    >
                      {c.severity === "HARD" ? "rígida" : "flexível"}
                    </Selo>
                    {implicita && <Selo tom="neutro">implícita</Selo>}
                    <Selo tom={c.active ? "positivo" : "neutro"}>
                      {c.active ? "ativa" : "inativa"}
                    </Selo>
                  </div>
                  <p className="text-muted-foreground mt-0.5">{DESCRICAO[c.kind] ?? c.kind}</p>
                  {/* Para as implícitas, "inativa" significa DISPENSA explícita —
                      não ausência de configuração (D-28). */}
                  {implicita && (
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      Nasce dos campos da equipe e vale sempre.{" "}
                      {c.active
                        ? "Desativar dispensa a exigência da equipe indicada."
                        : "Está DISPENSANDO a exigência da equipe indicada."}
                    </p>
                  )}
                  {c.params !== "{}" && (
                    <p className="text-muted-foreground mt-0.5 font-mono text-xs break-all">
                      {c.params}
                    </p>
                  )}
                </div>
                <Button size="sm" variant="outline" onClick={() => void alternar(c)}>
                  {c.active ? "Desativar" : "Ativar"}
                </Button>
              </div>
            );
          })}
          {restricoes.length === 0 && (
            <p className="text-muted-foreground p-6 text-center text-sm">
              Nenhuma restrição cadastrada.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
