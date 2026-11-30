/** Classifica e lê uma peça do processo completo (PDF na memória): ficha, contracheque, texto ou imagem. */
import { lerDocumentosPdf, palavrasDoPdf } from "@painel-ea/leitor-ficha";
import type { TipoPeca } from "./processo-completo";
import { textoDasPalavras } from "./texto-palavras";

/** Limite de cada peça enviada (o navegador já não manda as maiores). */
export const LIMITE_PECA = 4 * 1024 * 1024;

export { textoDasPalavras };

export async function lerPeca(dados: Uint8Array): Promise<{ tipo: TipoPeca; texto?: string }> {
  // só PDF (no ZIP do SPED, algumas peças vêm sem a extensão)
  if (String.fromCharCode(...dados.slice(0, 5)) !== "%PDF-") return { tipo: "ignorada" };
  const palavras = await palavrasDoPdf(dados);
  if (!palavras.length) return { tipo: "imagem" };
  try {
    const docs = await lerDocumentosPdf(dados);
    const [cc] = docs;
    if (cc?.tipo === "contracheque" && (cc.contracheque.cabecalho.banco || cc.contracheque.cabecalho.conta)) return { tipo: "contracheque" };
    if (docs.some((d) => d.tipo === "ficha" && d.ficha.ano && d.ficha.linhas.length)) return { tipo: "ficha" };
  } catch {
    // não é ficha nem contracheque: segue como texto
  }
  return { tipo: "texto", texto: textoDasPalavras(palavras) };
}
