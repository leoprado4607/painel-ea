"use server";
import { cpfValido, normalizarFormatado, precCpValido, textoSemFormatacao } from "@painel-ea/engine";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ehDonoDoProcesso } from "@/lib/processo";
import { postoAbreviado } from "@/lib/postos";
import { preencherReceitas } from "@/lib/receitas";
import { sessao } from "@/lib/sessao";
import { LIMITE_DOCUMENTO } from "@/lib/amparo";
import { auxFardAutomatico, dadosAuxFard, dataDoFato, normalizarAuxFard } from "@/lib/aux-fard";
import { documentosComplSalMin, ESPECIE_COMPL_SAL_MIN, explicacaoComplSalMin } from "@/lib/compl-sal-min";
import { ESPECIES_DIVIDA, OMS_VINCULACAO, SITUACOES } from "@/lib/tipos";
import { BOLETINS_ADT, DOCUMENTOS_AVERBACAO, numeroBoletimValido, OMS_AVERBACAO } from "@/lib/averbacao";
import { numeroProcessoValido } from "@/lib/numero-processo";

/** Quadros de texto formatado de Informações que vão para o verso da Solicitação de Pagamento, com o limite de caracteres. */
const QUADROS_VERSO = [
  { chave: "explicacao", limite: 800 },
] as const;

export interface EstadoForm { erro?: string; campos?: Record<string, string> }

/** Campos do formulário "Informações" que não podem ficar em branco (só a pensão judicial, sim/não, fica de fora). */
const OBRIGATORIOS = [
  "posto_graduacao", "nome", "prec_cp", "identidade", "cpf", "situacao", "om_vinculacao", "banco", "agencia", "conta",
  "periodo_inicio", "periodo_fim", "especie_divida", "numero", "ano", "data_requerimento",
  "documento_averbacao", "bi_numero", "om_averbacao", "bi_data",
];

const txt = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v === "" ? null : v;
};
/** "2016-01" (input type=month) → "2016-01-01" */
/** Início e fim da dívida: data do calendário ("2025-06-15"); aceita também só o mês ("2025-06" → dia 1). Só ano e mês contam no cálculo. */
const dataPeriodo = (v: string | null) => (!v ? null : /^\d{4}-\d{2}$/.test(v) ? `${v}-01` : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function salvarProcesso(processoId: string | null, _: EstadoForm | undefined, f: FormData): Promise<EstadoForm> {
  const { supabase } = await sessao();
  const campos: Record<string, string> = {};
  // Auxílio-fardamento automático: documento e explicação ficam ocultos em Informações (o sistema os propõe em
  // "Lançar valor devido"); aqui não são exigidos nem gravados, para não apagar o que já foi preenchido lá
  const atualVerso = processoId
    ? (await supabase.from("processo").select("especie_divida, complementos").eq("id", processoId).single()).data
    : null;
  const versoOculto = !!atualVerso && auxFardAutomatico(atualVerso);
  // todos os campos são obrigatórios (decisão de 21/10/2026); o Nr Adt e o BI/BAR do Adt, só quando o documento é "Adt"
  // Auxílio-fardamento automático: só a data do fato (o fim da dívida é a mesma data, 07/12/2026)
  const obrigatorios = versoOculto ? OBRIGATORIOS.filter((k) => k !== "periodo_fim") : OBRIGATORIOS;
  for (const k of [...obrigatorios, ...(txt(f, "documento_averbacao") === "Adt" ? ["adt_numero", "adt_boletim"] : [])]) {
    if (!txt(f, k)) campos[k] = "Preencha este campo.";
  }
  // quadros do verso: marcação limpa (só b/i/u), obrigatórios e com limite de caracteres do texto
  const quadros: Record<string, unknown> = {};
  // complemento de salário mínimo: explicação automática (ano do requerimento e período), salvo se o operador a editou,
  // e o DIEx da base de cálculo fixo como 2º documento (lib/compl-sal-min)
  const complSalMin = txt(f, "especie_divida") === ESPECIE_COMPL_SAL_MIN;
  const explicacaoAutomatica = complSalMin && f.get("c.explicacao_editada") !== "1";
  if (!versoOculto) {
  if (complSalMin) quadros.explicacaoEditada = !explicacaoAutomatica;
  if (explicacaoAutomatica) quadros.explicacao = explicacaoComplSalMin(txt(f, "data_requerimento"), dataPeriodo(txt(f, "periodo_inicio")), dataPeriodo(txt(f, "periodo_fim")));
  else for (const { chave, limite } of QUADROS_VERSO) {
    const m = normalizarFormatado(String(f.get(`c.${chave}`) ?? ""));
    const n = textoSemFormatacao(m).trim().length;
    if (!n) campos[`c.${chave}`] = "Preencha este campo.";
    else if (n > limite) campos[`c.${chave}`] = `Use no máximo ${limite} caracteres (tem ${n}).`;
    quadros[chave] = m;
  }
  // documentos que materializam o direito: um por caixa (uma linha, até 100 caracteres cada); o 1º é obrigatório, os extras vazios saem
  const documentos = f.getAll("c.amparo").map((v) => normalizarFormatado(String(v)).replace(/\n/g, " ").trim());
  documentos.forEach((m, i) => {
    const n = textoSemFormatacao(m).trim().length;
    const chave = i ? `c.amparo.${i}` : "c.amparo";
    if (!n && i === 0) campos[chave] = "Preencha este campo.";
    else if (n > LIMITE_DOCUMENTO) campos[chave] = `Use no máximo ${LIMITE_DOCUMENTO} caracteres (tem ${n}).`;
  });
  const preenchidos = documentos.filter((m) => textoSemFormatacao(m).trim());
  quadros.amparo = (complSalMin ? documentosComplSalMin(preenchidos) : preenchidos).join("\n");
  }
  const nome = txt(f, "nome");
  const prec = txt(f, "prec_cp");
  if (prec && !precCpValido(prec)) campos.prec_cp = "Prec-CP com dígito verificador inválido.";
  const cpf = txt(f, "cpf");
  if (cpf && !cpfValido(cpf)) campos.cpf = "CPF inválido.";
  const situacao = txt(f, "situacao");
  if (situacao && !SITUACOES.includes(situacao)) campos.situacao = "Escolha a situação do militar na lista.";
  const omVinculacao = txt(f, "om_vinculacao");
  if (omVinculacao && !OMS_VINCULACAO.some((o) => o.nome === omVinculacao)) campos.om_vinculacao = "Escolha a OM de vinculação na lista.";
  const especie = txt(f, "especie_divida");
  if (especie && !ESPECIES_DIVIDA.includes(especie)) campos.especie_divida = "Escolha a espécie da dívida na lista.";
  // averbação: documento e OM só da lista; Nr BI/BAR com 3 dígitos; Nr Adt só quando o documento é "Adt"
  const documentoAverbacao = txt(f, "documento_averbacao");
  if (documentoAverbacao && !(DOCUMENTOS_AVERBACAO as readonly string[]).includes(documentoAverbacao)) campos.documento_averbacao = "Escolha BI, Adt ou BAR.";
  const omAverbacao = txt(f, "om_averbacao");
  if (omAverbacao && !(OMS_AVERBACAO as readonly string[]).includes(omAverbacao)) campos.om_averbacao = "Escolha a OM na lista.";
  const nrProcesso = txt(f, "numero");
  if (nrProcesso && !numeroProcessoValido(nrProcesso)) campos.numero = "Use o formato 00000.000000/0000-00.";
  const nrBoletim = txt(f, "bi_numero");
  if (nrBoletim && !numeroBoletimValido(nrBoletim)) campos.bi_numero = "Use até 3 dígitos (ex.: 45).";
  const nrAdt = documentoAverbacao === "Adt" ? txt(f, "adt_numero") : null;
  if (nrAdt && !/^\d{1,3}$/.test(nrAdt)) campos.adt_numero = "Até 3 dígitos.";
  const boletimAdt = documentoAverbacao === "Adt" ? txt(f, "adt_boletim") : null;
  if (boletimAdt && !(BOLETINS_ADT as readonly string[]).includes(boletimAdt)) campos.adt_boletim = "Escolha BI ou BAR.";
  const ini = dataPeriodo(txt(f, "periodo_inicio")), fim = versoOculto ? ini : dataPeriodo(txt(f, "periodo_fim"));
  if (versoOculto && !ini) campos.periodo = "Informe a data do fato gerador.";
  else if (!ini || !fim) campos.periodo = "Informe o início e o fim da dívida.";
  else if (fim < ini) campos.periodo = "O fim da dívida é anterior ao início.";
  if (Object.keys(campos).length) return { erro: "Corrija os campos destacados.", campos };

  const militar = {
    nome, posto_graduacao: postoAbreviado(txt(f, "posto_graduacao")), prec_cp: prec, identidade: txt(f, "identidade"),
    cpf, banco: txt(f, "banco"), agencia: txt(f, "agencia"), conta: txt(f, "conta"), situacao: txt(f, "situacao"),
    om_vinculacao: txt(f, "om_vinculacao"),
  };
  const processo = {
    numero: txt(f, "numero"), ano: txt(f, "ano") ? Number(txt(f, "ano")) : null,
    data_requerimento: txt(f, "data_requerimento"), bi_numero: nrBoletim, bi_data: txt(f, "bi_data"),
    documento_averbacao: documentoAverbacao, adt_numero: nrAdt, adt_boletim: boletimAdt, om_averbacao: omAverbacao,
    especie_divida: txt(f, "especie_divida"), periodo_inicio: ini, periodo_fim: fim,
    possui_pensao_judicial: f.get("possui_pensao_judicial") === "on",
  };

  if (processoId) {
    const { data: atual } = await supabase.from("processo").select("militar_id, complementos").eq("id", processoId).single();
    if (!atual) return { erro: "Processo não encontrado." };
    const r1 = await supabase.from("militar").update(militar).eq("id", atual.militar_id);
    // Auxílio-fardamento automático: a data do fato daqui é a do 2º fato no quadro de "Lançar valor devido"
    if (versoOculto && ini) {
      const af = normalizarAuxFard(dadosAuxFard(atual.complementos));
      if (dataDoFato(af) !== ini) quadros.auxFard = { ...af, fato2: { ...af.fato2, data: ini }, ultimaPromocao: "" };
    }
    const r2 = await supabase.from("processo").update({ ...processo, complementos: { ...(atual.complementos ?? {}), ...quadros } }).eq("id", processoId);
    if (r1.error || r2.error) return { erro: (r1.error ?? r2.error)!.message };
    // o período pode ter mudado: refaz as receitas vindas das fichas (sem tocar nos digitados)
    try { await preencherReceitas(supabase, processoId); } catch (e) { return { erro: (e as Error).message }; }
    revalidatePath(`/processos/${processoId}`, "layout");
    redirect(`/processos/${processoId}/rubricas`);
  }

  // processo novo só pelos documentos (fichas financeiras e contracheque obrigatórios): ver criarProcessoDeDocumentos
  return { erro: "Para criar um cálculo, use “Novo cálculo” e envie as fichas financeiras e o contracheque." };
}

/**
 * Exclui um processo (só o Admin; o banco também só permite ao Admin). Saem junto, em cascata, lançamentos,
 * rubricas e registros dos documentos; os PDFs emitidos são removidos do Storage; o militar é apagado se não
 * tiver outro processo. A exclusão fica registrada na auditoria.
 */
export async function excluirProcesso(processoId: string): Promise<{ erro?: string }> {
  const { supabase, perfil } = await sessao();
  const { data: processo } = await supabase.from("processo").select("id, militar_id, criado_por").eq("id", processoId).maybeSingle();
  if (!processo) return { erro: "Processo não encontrado." };
  if (!ehDonoDoProcesso(perfil, processo)) return { erro: "Só quem criou o processo (ou o Admin) pode excluí-lo." };
  const { data: docs } = await supabase.from("documento").select("caminho_storage").eq("processo_id", processoId);
  const { data: apagados, error } = await supabase.from("processo").delete().eq("id", processoId).select("id");
  if (error) return { erro: error.message };
  if (!apagados?.length) return { erro: "Não foi possível excluir o processo." };
  const caminhos = (docs ?? []).map((d) => d.caminho_storage).filter(Boolean);
  if (caminhos.length) await supabase.storage.from("documentos").remove(caminhos);
  const { count } = await supabase.from("processo").select("id", { count: "exact", head: true }).eq("militar_id", processo.militar_id);
  if (!count) await supabase.from("militar").delete().eq("id", processo.militar_id);
  revalidatePath("/processos");
  return {};
}
