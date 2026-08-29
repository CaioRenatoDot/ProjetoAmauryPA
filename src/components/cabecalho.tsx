"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { gravarPerfil, lerPerfil, PERFIS, type Perfil } from "@/lib/perfil";

const LINKS = [
  { href: "/alocacao", rotulo: "Alocação", perfil: "CG" as const },
  { href: "/dashboard", rotulo: "Dashboard", perfil: "CG" as const },
  { href: "/excecoes", rotulo: "Exceções", perfil: "CG" as const },
  { href: "/comparacao", rotulo: "Comparação", perfil: "CG" as const },
  { href: "/equipes", rotulo: "Equipes", perfil: "CS" as const },
  { href: "/restricoes", rotulo: "Restrições", perfil: null },
  { href: "/salas", rotulo: "Salas", perfil: "CG" as const },
  { href: "/auditoria", rotulo: "Auditoria", perfil: "CG" as const },
];

export function Cabecalho() {
  const caminho = usePathname();
  const [perfil, setPerfil] = useState<Perfil>("CG");

  useEffect(() => setPerfil(lerPerfil()), []);

  function trocar(p: Perfil) {
    setPerfil(p);
    gravarPerfil(p);
    // Recarrega para que as telas releiam os dados com o novo perfil no header.
    window.location.reload();
  }

  // Segregação de visão (§2): o CS não enxerga dashboard, auditoria nem o motor.
  const visiveis = LINKS.filter((l) => l.perfil === null || l.perfil === perfil);

  return (
    <header className="border-b">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          SIGEC
        </Link>
        <nav className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
          {visiveis.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "text-muted-foreground hover:text-foreground",
                caminho === l.href && "text-foreground font-medium",
              )}
            >
              {l.rotulo}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Perfil:</span>
          <select
            value={perfil}
            onChange={(e) => trocar(e.target.value as Perfil)}
            className="border-input bg-background rounded-md border px-2 py-1 text-sm"
            aria-label="Perfil do usuário"
          >
            {(Object.keys(PERFIS) as Perfil[]).map((p) => (
              <option key={p} value={p}>
                {PERFIS[p].nome}
              </option>
            ))}
          </select>
        </div>
      </div>
    </header>
  );
}
