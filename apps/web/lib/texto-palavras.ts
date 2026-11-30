/** Texto de uma peça a partir das palavras do PDF (usado no servidor e no navegador). */
import type { Palavra } from "@painel-ea/leitor-ficha";

const LIMITE_TEXTO = 30_000;

/** Texto da peça em linhas, na ordem de leitura (página, altura, coluna). */
export function textoDasPalavras(palavras: Palavra[]): string {
  const ordenadas = [...palavras].sort((a, b) => a.pagina - b.pagina || a.y - b.y || a.x - b.x);
  const linhas: { pagina: number; y: number; partes: Palavra[] }[] = [];
  for (const p of ordenadas) {
    const ultima = linhas[linhas.length - 1];
    if (ultima && ultima.pagina === p.pagina && Math.abs(ultima.y - p.y) < 2.5) ultima.partes.push(p);
    else linhas.push({ pagina: p.pagina, y: p.y, partes: [p] });
  }
  return linhas.map((l) => l.partes.sort((a, b) => a.x - b.x).map((p) => p.texto).join(" ")).join("\n").slice(0, LIMITE_TEXTO);
}

