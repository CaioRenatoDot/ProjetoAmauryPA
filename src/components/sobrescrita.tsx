"use client";

import { CheckCircle2, ShieldAlert, User } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { Allocation, ConstraintCheck } from "@/engine/types";
import { api } from "@/lib/perfil";

// Sobrescrita manual — T-049, RF-15, RF-16, Artigo VI.
//
// O diálogo revalida a sala escolhida em TEMPO REAL e mostra o aviso ANTES de o
// usuário confirmar. Mas ele nunca desabilita o botão por causa da violação: o
// sistema informa o custo, e a decisão é do Coordenador Geral. Bloquear aqui
// seria trocar a decisão humana pela da máquina.
//
// O que ele exige é a JUSTIFICATIVA. Essa sim é obrigatória — sem ela não há
// registro auditável do porquê, e a API devolve 400.

interface Sala {
  id: string;
  code: string;
  floor: number;
  capacity: number;
  available: boolean;
}

interface Revalidacao {
  checks: ConstraintCheck[];
  hardViolations: { constraint: string; detail: string }[];
  violaRestricaoRigida: boolean;
}

export function DialogoSobrescrita({
  alocacao,
  runId,
  aberto,
  aoFechar,
  aoConcluir,
}: {
  alocacao: Allocation;
  runId: string;
  aberto: boolean;
  aoFechar: () => void;
  aoConcluir: (mensagem: string) => void;
}) {
  const [salas, setSalas] = useState<Sala[]>([]);
  const [destino, setDestino] = useState<string>("");
  const [justificativa, setJustificativa] = useState("");
  const [revalidacao, setRevalidacao] = useState<Revalidacao | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!aberto) return;
    setDestino("");
    setJustificativa("");
    setRevalidacao(null);
    setErro(null);
    void api<{ rooms: Sala[] }>("/api/rooms").then((r) =>
      setSalas(r.rooms.filter((s) => s.available)),
    );
  }, [aberto]);

  // Revalidação a cada troca de sala (RF-15). Não persiste nada.
  useEffect(() => {
    if (destino === "" || !aberto) {
      setRevalidacao(null);
      return;
    }
    void api<Revalidacao>("/api/allocations/validate", {
      method: "POST",
      body: JSON.stringify({ teamId: alocacao.teamId, roomId: destino, runId }),
    })
      .then(setRevalidacao)
      .catch(() => setRevalidacao(null));
  }, [destino, aberto, alocacao.teamId, runId]);

  async function confirmar() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await api<{
        warning: string | null;
        override: { overridesHardConstraint: boolean };
      }>(`/api/runs/${runId}/overrides`, {
        method: "POST",
        body: JSON.stringify({
          teamId: alocacao.teamId,
          toRoomId: destino,
          justification: justificativa,
        }),
      });
      aoConcluir(
        r.override.overridesHardConstraint
          ? `Sobrescrita registrada COM violação de restrição rígida — marcada na auditoria.`
          : "Sobrescrita registrada.",
      );
      aoFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao registrar a sobrescrita.");
    } finally {
      setEnviando(false);
    }
  }

  const salaDestino = salas.find((s) => s.id === destino);
  const podeConfirmar = destino !== "" && justificativa.trim().length > 0 && !enviando;

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Sobrescrever alocação</DialogTitle>
          <DialogDescription>
            {alocacao.teamName} ({alocacao.teamSize} pessoas) está na sala {alocacao.roomCode}. O
            sistema recomenda; a decisão é sua (Artigo VI).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div>
            <label htmlFor="sala-destino" className="mb-1 block font-medium">
              Nova sala
            </label>
            <select
              id="sala-destino"
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
              className="border-input bg-background w-full rounded-md border px-2 py-1.5"
            >
              <option value="">Selecione…</option>
              {salas.map((s) => (
                <option key={s.id} value={s.id}>
                  Sala {s.code} — andar {s.floor}, capacidade {s.capacity}
                </option>
              ))}
            </select>
          </div>

          {revalidacao !== null && salaDestino !== undefined && (
            <div
              className={
                revalidacao.violaRestricaoRigida
                  ? "border-danger/60 bg-danger-surface rounded-lg border-2 p-3"
                  : "border-success/40 bg-success-surface rounded-lg border p-3"
              }
            >
              {revalidacao.violaRestricaoRigida ? (
                <>
                  <p className="text-danger-foreground flex items-center gap-1.5 font-semibold tracking-wide uppercase">
                    <ShieldAlert className="size-4 shrink-0" aria-hidden />
                    Atenção: viola restrição rígida
                  </p>
                  <ul className="text-danger-foreground mt-1 space-y-0.5">
                    {revalidacao.hardViolations.map((v, i) => (
                      <li key={`${v.constraint}-${i}`}>
                        <span className="font-medium">{v.constraint}</span> — {v.detail}
                      </li>
                    ))}
                  </ul>
                  <p className="text-danger-foreground/85 mt-2 text-xs">
                    A sobrescrita será registrada e marcada na auditoria. O sistema não bloqueia sua
                    decisão.
                  </p>
                </>
              ) : (
                <p className="text-success-foreground flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                  Nenhuma restrição rígida violada nesta sala.
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="justificativa" className="mb-1 block font-medium">
              Justificativa <span className="text-muted-foreground">(obrigatória)</span>
            </label>
            <Textarea
              id="justificativa"
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              placeholder="Por que esta sala, apesar da recomendação do sistema?"
              rows={3}
            />
          </div>

          {erro !== null && <p className="text-destructive">{erro}</p>}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={aoFechar}>
            Cancelar
          </Button>
          {/* Habilitado mesmo com violação: o que falta para confirmar é a
              justificativa, nunca a conformidade. */}
          <Button onClick={() => void confirmar()} disabled={!podeConfirmar}>
            <User className="size-4" aria-hidden />
            {enviando ? "Registrando…" : "Confirmar sobrescrita"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
