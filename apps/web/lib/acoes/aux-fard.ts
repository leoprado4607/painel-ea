"use server";
import { revalidatePath } from "next/cache";
import { textoBoletim } from "@/lib/averbacao";
import { auxFardAutomatico, casoAuxFard, dataDoFato, normalizarAuxFard, planoAuxFard, TIPOS_FATO, type DadosAuxFard, type FatoGerador } from "@/lib/aux-fard";
import { fichasLidasValidas, preencherReceitas } from "@/lib/receitas";
import { sessao } from "@/lib/sessao";
import { gravarTextosVerso, textosSugeridos, type TextosVerso } from "@/lib/textos-verso";
import { categoriaSoldo } from "@/lib/soldos";

const data = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const fato = (f: FatoGerador | undefined): FatoGerador => ({
  tipo: TIPOS_FATO.find((t) => t.id === f?.tipo)?.id,
  data: data(f?.data),
  categoria: categoriaSoldo(f?.categoria)?.id ?? "",
  multiplicador: f?.multiplicador === 1 || f?.multiplicador === 1.5 ? f.multiplicador : null,
});

/** O auxílio-fardamento é devido numa data (a do fato), não num período: início e fim da dívida são essa data (1 mês). */
const periodoDoFato = (d: string) => ({ periodo_inicio: d, periodo_fim: d });

/** Limpa o que vem da tela (só os campos conhecidos, com a forma certa). */
function limpar(d: DadosAuxFard): DadosAuxFard {
  const vinculos = Object.fromEntries(Object.entries(d.vinculos ?? {})
    .filter(([k, v]) => /^\d{4}-\d{1,2}-[A-Z0-9]+$/.test(k) && (v === 0 || v === 1 || v === 2 || v === 3)));
  return {
    caso: casoAuxFard(d.caso),
    // o 1º fato só vale no caso de mesma data (posto do triênio); no art. 61 não é informado (07/12/2026)
    fato1: casoAuxFard(d.caso) === "mesma_data" ? fato(d.fato1) : {}, fato2: fato(d.fato2),
    ato2: typeof d.ato2 === "string" ? d.ato2.trim().slice(0, 100) : "",
    ultimaPromocao: data(d.ultimaPromocao),
    vinculos,
    declaracaoSemAcao: d.declaracaoSemAcao === true, reconhecimento: d.reconhecimento === true, semControversia: d.semControversia === true,
    prescricaoInterrompida: d.prescricaoInterrompida === true, reintegradoSemExpediente: d.reintegradoSemExpediente === true,
    ordemJudicial: d.ordemJudicial === true, anexosConferidos: d.anexosConferidos === true,
    relacionados: typeof d.relacionados === "string" ? d.relacionados.trim().slice(0, 300) : "",
  };
}

/**
 * Grava o quadro do Auxílio-fardamento e refaz devido e recebido automáticos.
 * Os textos do verso editados pelo operador ficam no quadro (lib/textos-verso).
 * Com usarTextos, a explicação do não pagamento e o documento que materializa o direito (verso) recebem os editados ou, sem eles, os sugeridos.
 */
export async function salvarAuxFard(processoId: string, dados: DadosAuxFard, usarTextos: boolean, textosEditados?: TextosVerso | null): Promise<{ erro?: string; ok?: true }> {
  try {
    const { supabase } = await sessao();
    const { data: p } = await supabase.from("processo")
      .select("situacao, especie_divida, complementos, periodo_inicio, fichas_lidas, data_requerimento, documento_averbacao, adt_numero, adt_boletim, bi_numero, bi_data, om_averbacao")
      .eq("id", processoId).maybeSingle();
    if (!p) return { erro: "Processo não encontrado." };
    if (p.situacao !== "rascunho") return { erro: "Processo já emitido. Use “Corrigir” na aba Impressão para alterar." };
    if (!auxFardAutomatico(p)) return { erro: "Este processo não usa o cálculo automático do Auxílio-fardamento." };
    const auxFard = limpar(normalizarAuxFard(dados));
    // 2º fato "3 anos": a data é contada da última promoção do requerimento, quando informada
    if (auxFard.caso === "art61" && auxFard.fato2?.tipo === "trienio") auxFard.fato2 = { ...auxFard.fato2, data: dataDoFato(auxFard) ?? "" };
    const complementos: Record<string, unknown> = { ...((p.complementos as object) ?? {}), auxFard };
    const plano = planoAuxFard({
      fichas: fichasLidasValidas(p.fichas_lidas), dados: auxFard, dataRequerimento: p.data_requerimento,
      periodoInicio: p.periodo_inicio, averbacao: textoBoletim(p), hoje: new Date().toISOString().slice(0, 10),
    });
    const erroTextos = gravarTextosVerso({ complementos, quadro: auxFard, sugeridos: textosSugeridos(plano.textos), editados: textosEditados, usar: usarTextos });
    if (erroTextos) return { erro: erroTextos };
    // a data do fato (2º fato) é a data da dívida em Informações (07/12/2026): o mês dela é a competência
    const periodo = auxFard.fato2?.data ? periodoDoFato(auxFard.fato2.data) : null;
    const { error } = await supabase.from("processo").update({ complementos, ...(periodo ?? {}) }).eq("id", processoId);
    if (error) return { erro: error.message };
    await preencherReceitas(supabase, processoId);
    revalidatePath(`/processos/${processoId}`, "layout");
    return { ok: true };
  } catch (e) {
    return { erro: (e as Error).message };
  }
}
