"use client";

import { CircleAlert, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabela, TituloPagina } from "@/components/layout-comum";
import { api } from "@/lib/perfil";

// T-046 — passo 2 do roteiro: o Coordenador de Setor altera o tamanho de uma
// equipe. Escopo enxuto de propósito (D-23): só listar e editar `size`.
//
// Editar o tamanho invalida a alocação vigente, porque muda o `inputHash`. A
// tela avisa em vez de deixar o usuário descobrir depois olhando um dashboard
// que não corresponde mais aos dados.

interface Equipe {
  id: string;
  sectorId: string;
  name: string;
  size: number;
  shift: string;
  priority: number;
}

interface Setor {
  id: string;
  name: string;
}

export default function EquipesPage() {
  const [setores, setSetores] = useState<Setor[]>([]);
  const [equipes, setEquipes] = useState<Equipe[]>([]);
  const [setorId, setSetorId] = useState<string>("");
  const [editando, setEditando] = useState<string | null>(null);
  const [valor, setValor] = useState<string>("");
  const [alterada, setAlterada] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    void api<{ sectors: Setor[] }>("/api/sectors").then((s) => {
      setSetores(s.sectors);
      setSetorId(s.sectors[0]?.id ?? "");
    });
  }, []);

  useEffect(() => {
    if (setorId === "") return;
    void api<{ teams: Equipe[] }>(`/api/teams?sectorId=${setorId}`).then((t) =>
      setEquipes(t.teams),
    );
  }, [setorId]);

  async function salvar(equipe: Equipe) {
    const novo = Number(valor);
    if (!Number.isInteger(novo) || novo <= 0) {
      setErro("O tamanho precisa ser um inteiro positivo.");
      return;
    }
    setErro(null);
    try {
      const r = await api<{ team: Equipe }>("/api/teams", {
        method: "PATCH",
        body: JSON.stringify({ id: equipe.id, size: novo }),
      });
      setEquipes((atual) => atual.map((e) => (e.id === r.team.id ? r.team : e)));
      setAlterada(`${equipe.name}: ${equipe.size} → ${novo} pessoas`);
      setEditando(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar.");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <TituloPagina
        icone={Users}
        titulo="Equipes"
        descricao="O Coordenador de Setor enxerga e edita apenas o próprio setor (§2)."
        acoes={
          <select
            value={setorId}
            onChange={(e) => setSetorId(e.target.value)}
            className="border-input bg-background hover:bg-muted h-9 rounded-md border px-2 text-sm transition-colors"
            aria-label="Setor"
          >
            {setores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        }
      />

      {erro !== null && (
        <Alert variant="destructive">
          <CircleAlert className="size-4" aria-hidden />
          <AlertTitle>Erro</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {alterada !== null && (
        <Alert>
          <AlertTitle>Equipe atualizada</AlertTitle>
          <AlertDescription>
            {alterada}. A alocação vigente foi calculada sobre os dados anteriores — gere uma nova
            proposta em <strong>Alocação</strong> para refleti-la.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{equipes.length} equipe(s)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Tabela
            cabecalho={
              <>
                <th>Equipe</th>
                <th>Turno</th>
                <th>Prioridade</th>
                <th>Pessoas</th>
                <th />
              </>
            }
          >
            {equipes.map((e) => (
              <tr key={e.id}>
                <td className="font-medium">{e.name}</td>
                <td className="text-muted-foreground text-xs">{e.shift}</td>
                <td className="text-muted-foreground">{e.priority}</td>
                <td>
                  {editando === e.id ? (
                    <Input
                      autoFocus
                      type="number"
                      min={1}
                      value={valor}
                      onChange={(ev) => setValor(ev.target.value)}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter") void salvar(e);
                        if (ev.key === "Escape") setEditando(null);
                      }}
                      className="h-8 w-24"
                    />
                  ) : (
                    <span className="tabular-nums">{e.size}</span>
                  )}
                </td>
                <td className="text-right">
                  {editando === e.id ? (
                    <span className="flex justify-end gap-1">
                      <Button size="sm" onClick={() => void salvar(e)}>
                        Salvar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditando(null)}>
                        Cancelar
                      </Button>
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditando(e.id);
                        setValor(String(e.size));
                      }}
                    >
                      Editar
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Tabela>
          {equipes.length === 0 && (
            <p className="text-muted-foreground p-6 text-center text-sm">
              Nenhuma equipe neste setor.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
