import { AlertCircle, CheckCircle2, MinusCircle, ShieldAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ConstraintCheck } from "@/engine/types";
import type { Tom } from "@/components/layout-comum";

// Um único lugar decide como cada estado se parece. Se a tradução
// "status → cor + ícone" ficasse espalhada pelas telas, a distinção que D-27
// criou sobreviveria em umas e morreria em outras — e o usuário leria
// conformidade onde houve escolha.

export interface Aparencia {
  rotulo: string;
  tom: Tom;
  icone: LucideIcon;
  /** Classes de borda/fundo/texto para blocos maiores que um selo. */
  classe: string;
}

export const APARENCIA_CHECK: Record<ConstraintCheck["status"], Aparencia> = {
  PASS: {
    rotulo: "atendida",
    tom: "positivo",
    icone: CheckCircle2,
    classe: "border-success/30 bg-success-surface text-success-foreground",
  },
  NOT_MET: {
    rotulo: "não atendida",
    tom: "atencao",
    icone: AlertCircle,
    classe: "border-warning/45 bg-warning-surface text-warning-foreground",
  },
  NOT_APPLICABLE: {
    rotulo: "não aplicável",
    tom: "neutro",
    icone: MinusCircle,
    classe: "border-border bg-muted/50 text-muted-foreground",
  },
};

/**
 * Violação de restrição RÍGIDA. Não é um `status` de check — o schema torna
 * `NOT_MET` em `HARD` impossível por construção (D-27) —, então ganha aparência
 * própria: só chega à tela por intervenção humana registrada (Artigo VI).
 */
export const APARENCIA_VIOLACAO: Aparencia = {
  rotulo: "violação rígida",
  tom: "risco",
  icone: ShieldAlert,
  classe: "border-danger/45 bg-danger-surface text-danger-foreground",
};
