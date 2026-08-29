"use client";

import {
  AlertTriangle,
  GitCompare,
  LayoutDashboard,
  Moon,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { gravarPerfil, lerPerfil, PERFIS, type Perfil } from "@/lib/perfil";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/alocacao", rotulo: "Alocação", icone: Sparkles, perfil: "CG" as const },
  { href: "/dashboard", rotulo: "Dashboard", icone: LayoutDashboard, perfil: "CG" as const },
  { href: "/excecoes", rotulo: "Exceções", icone: AlertTriangle, perfil: "CG" as const },
  { href: "/comparacao", rotulo: "Comparação", icone: GitCompare, perfil: "CG" as const },
  { href: "/equipes", rotulo: "Equipes", icone: Users, perfil: "CS" as const },
  { href: "/restricoes", rotulo: "Restrições", icone: SlidersHorizontal, perfil: null },
  { href: "/auditoria", rotulo: "Auditoria", icone: ScrollText, perfil: "CG" as const },
];

const CHAVE_TEMA = "sigec:tema";

export function Cabecalho() {
  const caminho = usePathname();
  const [perfil, setPerfil] = useState<Perfil>("CG");
  const [escuro, setEscuro] = useState(false);

  useEffect(() => {
    setPerfil(lerPerfil());
    // O tema já foi aplicado pelo script de `layout.tsx`, antes da primeira
    // pintura. Aqui só espelhamos o estado do DOM para o botão — recalcular a
    // preferência abriria espaço para os dois discordarem.
    setEscuro(document.documentElement.classList.contains("dark"));
  }, []);

  function alternarTema() {
    const novo = !escuro;
    setEscuro(novo);
    document.documentElement.classList.toggle("dark", novo);
    try {
      window.localStorage.setItem(CHAVE_TEMA, novo ? "escuro" : "claro");
    } catch {
      // Armazenamento bloqueado: a escolha vale só nesta sessão.
    }
  }

  function trocarPerfil(p: Perfil) {
    setPerfil(p);
    gravarPerfil(p);
    window.location.reload();
  }

  // Segregação de visão (§2): o CS não enxerga dashboard, auditoria nem o motor.
  const visiveis = LINKS.filter((l) => l.perfil === null || l.perfil === perfil);

  return (
    <header className="bg-background/80 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50 border-b backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md text-[0.65rem] font-bold tracking-tight">
            SG
          </span>
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">SIGEC</span>
        </Link>

        <nav className="flex flex-1 items-center gap-0.5 overflow-x-auto">
          {visiveis.map((l) => {
            const ativo = caminho === l.href;
            const Icone = l.icone;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors",
                  ativo
                    ? "bg-accent text-accent-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted",
                )}
              >
                <Icone className="size-4 shrink-0" aria-hidden />
                <span className="hidden md:inline">{l.rotulo}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <select
            value={perfil}
            onChange={(e) => trocarPerfil(e.target.value as Perfil)}
            className="border-input bg-background hover:bg-muted focus-visible:ring-ring/50 h-8 rounded-md border px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
            aria-label="Perfil do usuário"
          >
            {(Object.keys(PERFIS) as Perfil[]).map((p) => (
              <option key={p} value={p}>
                {PERFIS[p].nome}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={alternarTema}
            aria-label={escuro ? "Usar tema claro" : "Usar tema escuro"}
            className="border-input hover:bg-muted hover:text-foreground text-muted-foreground flex size-8 items-center justify-center rounded-md border transition-colors"
          >
            {escuro ? (
              <Sun className="size-4" aria-hidden />
            ) : (
              <Moon className="size-4" aria-hidden />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
