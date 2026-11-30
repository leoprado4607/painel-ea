"use server";
import { revalidatePath } from "next/cache";
import { textoBoletim } from "@/lib/averbacao";
import { limparDadosProporcionais } from "@/lib/ferias-proporcionais";
import { indenizFeriasAutomatico, planoIndenizFerias, type DadosIndenizFerias } from "@/lib/indeniz-ferias";
import { fichasLidasValidas, preencherReceitas } from "@/lib/receitas";
import { sessao } from "@/lib/sessao";
import { gravarTextosVerso, textosSugeridos, type TextosVerso } from "@/lib/textos-verso";

/**
 * Grava o quadro da Indenização de Férias e refaz devido e recebido automáticos. O período da dívida (Informações) passa
 * a ir do início do período aquisitivo à exclusão. Com usarTextos, o verso recebe os textos editados ou os sugeridos.
 */
export async function salvarIndenizFerias(processoId: string, dados: DadosIndenizFerias, usarTextos: boolean, textosEditados?: TextosVerso | null): Promise<{ erro?: string; ok?: true }> {
  try {
    const { supabase } = await sessao();
    const { data: p } = await supabase.from("processo")
      .select("situacao, especie_divida, complementos, periodo_inicio, periodo_fim, fichas_lidas, data_requerimento, documento_averbacao, adt_numero, adt_boletim, bi_numero, bi_data, om_averbacao")
      .eq("id", processoId).maybeSingle();
    if (!p) return { erro: "Processo não encontrado." };
    if (p.situacao !== "rascunho") return { erro: "Processo já emitido. Use “Corrigir” na aba Impressão para alterar." };
    if (!indenizFeriasAutomatico(p)) return { erro: "Este processo não usa o cálculo automático da Indenização de Férias." };
    const indenizFerias = limparDadosProporcionais(dados);
    const complementos: Record<string, unknown> = { ...((p.complementos as object) ?? {}), indenizFerias };
    const periodo = indenizFerias.inicioPeriodo && indenizFerias.dataExclusao
      ? { periodo_inicio: indenizFerias.inicioPeriodo, periodo_fim: indenizFerias.dataExclusao } : null;
    const plano = planoIndenizFerias({
      fichas: fichasLidasValidas(p.fichas_lidas), dados: indenizFerias, dataRequerimento: p.data_requerimento,
      periodoInicio: periodo?.periodo_inicio ?? p.periodo_inicio, periodoFim: periodo?.periodo_fim ?? p.periodo_fim,
      averbacao: textoBoletim(p), hoje: new Date().toISOString().slice(0, 10),
    });
    const erroTextos = gravarTextosVerso({ complementos, quadro: indenizFerias, sugeridos: textosSugeridos(plano.textos), editados: textosEditados, usar: usarTextos });
    if (erroTextos) return { erro: erroTextos };
    const { error } = await supabase.from("processo").update({ complementos, ...(periodo ?? {}) }).eq("id", processoId);
    if (error) return { erro: error.message };
    await preencherReceitas(supabase, processoId);
    revalidatePath(`/processos/${processoId}`, "layout");
    return { ok: true };
  } catch (e) {
    return { erro: (e as Error).message };
  }
}
