"use client";

import { animate, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

// Movimento é ferramenta de leitura, não enfeite. As três animações que o
// sistema usa existem para responder a uma pergunta:
//
//   cascata nos cartões  → em que ordem eu leio isto?
//   painel deslizando    → de onde veio este conteúdo?
//   número contando      → este valor acabou de mudar?
//
// Nada em laço, nada puramente decorativo, e tudo se desliga inteiro quando o
// sistema operacional pede menos movimento.

/** Intervalo entre cartões vizinhos na entrada em cascata, em segundos. */
export const PASSO_CASCATA = 0.04;

/**
 * `true` quando é permitido animar. `useReducedMotion` devolve `null` antes da
 * hidratação; tratamos isso como "ainda não sei" e não animamos, o que degrada
 * para o estado final em vez de para o inicial.
 */
export function useAnimacaoPermitida(): boolean {
  return useReducedMotion() === false;
}

/**
 * Conta de zero até `ate` na entrada. Começa em zero sem risco de divergência
 * de hidratação: os indicadores só são renderizados depois que a API responde,
 * ou seja, sempre no cliente.
 */
export function NumeroContado({
  ate,
  formatar,
  atraso = 0,
}: {
  ate: number;
  formatar: (n: number) => string;
  atraso?: number;
}) {
  const animar = useAnimacaoPermitida();
  const [n, setN] = useState(ate);

  useEffect(() => {
    if (!animar) {
      setN(ate);
      return;
    }
    setN(0);
    const controle = animate(0, ate, {
      duration: 0.6,
      delay: atraso,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: setN,
    });
    return () => {
      controle.stop();
    };
  }, [ate, animar, atraso]);

  // `suppressHydrationWarning` porque o valor exibido muda entre o primeiro
  // quadro e o seguinte por desenho, não por inconsistência de dados.
  return <span suppressHydrationWarning>{formatar(n)}</span>;
}
