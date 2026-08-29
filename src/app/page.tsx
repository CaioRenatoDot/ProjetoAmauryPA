import { Button } from "@/components/ui/button";

// Página provisória de T-001: existe apenas para confirmar que o andaime
// (Next 15 + TypeScript strict + Tailwind + shadcn/ui) compila e renderiza.
// É substituída pelo layout real em T-040.
export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 p-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">SIGEC</h1>
        <p className="text-muted-foreground">
          Sistema Inteligente de Gestão e Otimização de Espaços Corporativos.
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Andaime criado em T-001. O motor de alocação, a API e as telas ainda não existem —
        veja o backlog em <code className="font-mono">specs/04-tasks.md</code>.
      </p>
      <div>
        <Button disabled>Gerar Alocação Otimizada</Button>
      </div>
    </main>
  );
}
