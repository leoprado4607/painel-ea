"use server";
import { revalidatePath } from "next/cache";
import { textoBoletim } from "@/lib/averbacao";
import { adicFeriasAutomatico, PARCELAS, planoAdicFerias, type DadosAdicFerias } from "@/lib/adic-ferias";
import { fichasLidasValidas, preencherReceitas } from "@/lib/receitas";
import { sessao } from "@/lib/sessao";
import { gravarTextosVerso, textosSugeridos, type TextosVerso } from "@/lib/textos-verso";
import { categoriaSoldo } from "@/lib/soldos";
import { limparDadosProporcionais } from "@/lib/ferias-proporcionais";

const data = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const texto = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** Mês inteiro da data: "2025-12-08" → 01/12/2025 a 31/12/2025. */
const periodoDoMes = (d: string) => {
  const ano = +d.slice(0, 4), mes = +d.slice(5, 7);
  return { periodo_inicio: `${d.slice(0, 7)}-01`, periodo_fim: `${d.slice(0, 7)}-${String(new Date(Date.UTC(ano, mes, 0)).getUTCDate()).padStart(2, "0")}` };
};

/** Limpa o que vem da tela (só os campos conhecidos, com a forma certa). */
function limpar(d: DadosAdicFerias): DadosAdicFerias {
  if (d.modo === "proporcional") return { modo: "proporcional", ...limparDadosProporcionais(d) };
  const ids = new Set(PARCELAS.map((p) => p.id));
  const percentuais = Object.fromEntries(Object.entries(d.percentuais ?? {})
    .filter(([k, v]) => ids.has(k) && k !== "soldo" && typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 200)
    .map(([k, v]) => [k, Math.round(v * 100) / 100]));
  const vinculos = Object.fromEntries(Object.entries(d.vinculos ?? {})
    .filter(([k, v]) => /^\d{4}-\d{1,2}-[A-Z0-9]+$/.test(k) && typeof v === "boolean"));
  return {
    inicioFerias: data(d.inicioFerias),
    tipo: d.tipo === "rx" ? "rx" : "normal",
    categoria: categoriaSoldo(d.categoria)?.id ?? "",
    dataPromocao: data(d.dataPromocao),
    atoFerias: texto(d.atoFerias, 100), atoPromocao: texto(d.atoPromocao, 100),
    ...(Object.keys(percentuais).length ? { percentuais } : {}),
    vinculos,
    prescricaoInterrompida: d.prescricaoInterrompida === true,
  };
}

/**
 * Grava o quadro do Adicional de Férias e refaz devido e recebido automáticos. O período da dívida (Informações) passa
 * ao mês de início das férias. Com usarTextos, o verso recebe os textos editados ou, sem eles, os sugeridos.
 */
export async function salvarAdicFerias(processoId: string, dados: DadosAdicFerias, usarTextos: boolean, textosEditados?: TextosVerso | null): Promise<{ erro?: string; ok?: true }> {
  try {
    const { supabase } = await sessao();
    const { data: p } = await supabase.from("processo")
      .select("situacao, especie_divida, complementos, periodo_inicio, periodo_fim, fichas_lidas, data_requerimento, documento_averbacao, adt_numero, adt_boletim, bi_numero, bi_data, om_averbacao")
      .eq("id", processoId).maybeSingle();
    if (!p) return { erro: "Processo não encontrado." };
    if (p.situacao !== "rascunho") return { erro: "Processo já emitido. Use “Corrigir” na aba Impressão para alterar." };
    if (!adicFeriasAutomatico(p)) return { erro: "Este processo não usa o cálculo automático do Adicional de Férias." };
    const adicFerias = limpar(dados);
    const complementos: Record<string, unknown> = { ...((p.complementos as object) ?? {}), adicFerias };
    // gozo: o mês de início das férias; proporcional: do início do período aquisitivo à exclusão
    const periodo = adicFerias.modo === "proporcional"
      ? (adicFerias.inicioPeriodo && adicFerias.dataExclusao ? { periodo_inicio: adicFerias.inicioPeriodo, periodo_fim: adicFerias.dataExclusao } : null)
      : adicFerias.inicioFerias ? periodoDoMes(adicFerias.inicioFerias) : null;
    const plano = planoAdicFerias({
      fichas: fichasLidasValidas(p.fichas_lidas), dados: adicFerias, dataRequerimento: p.data_requerimento,
      periodoInicio: periodo?.periodo_inicio ?? p.periodo_inicio, periodoFim: periodo?.periodo_fim ?? p.periodo_fim, averbacao: textoBoletim(p), hoje: new Date().toISOString().slice(0, 10),
    });
    const erroTextos = gravarTextosVerso({ complementos, quadro: adicFerias, sugeridos: textosSugeridos(plano.textos), editados: textosEditados, usar: usarTextos });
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
