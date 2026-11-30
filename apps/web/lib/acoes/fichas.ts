"use server";
/**
 * Contracheques e fichas financeiras em PDF: o arquivo é lido na memória e descartado. Só os dados extraídos
 * vão para a tela de revisão e, depois de confirmados, para o banco (decisão de 19/10/2026: nada de guardar os PDFs).
 */
import { aplicarCorrespondencia, lerDocumentosPdf, PdfSemTexto, type FichaFinanceira } from "@painel-ea/leitor-ficha";
import { cardNovoCalculo } from "@/lib/novo-calculo";
import { lerProcesso, type Peca, type TipoPeca } from "@/lib/processo-completo";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dadosDoFavorecido, fichaValida, periodoDosDocumentos, type DadosLidos, type DocumentoExtraido } from "@/lib/favorecido";
import { inserirRubricasIniciais, omParaNovoProcesso } from "@/lib/processo";
import {
  fichasLidasDosDocumentos, fichasLidasValidas, mesclarFichasLidas, preencherReceitas, receitasDoPeriodo, tabelaCorrespondencia,
} from "@/lib/receitas";
import { sessao } from "@/lib/sessao";
import { textoBoletim } from "@/lib/averbacao";
import { gravarTextosVerso, textosSugeridos } from "@/lib/textos-verso";
import { CODIGOS_COMPL_SAL_MIN, complSalMinAutomatico, planoComplSalMin } from "@/lib/compl-sal-min";
import { auxFardAutomatico, CODIGOS_AUX_FARD, dadosAuxFard, planoAuxFard, rubricasAuxFard } from "@/lib/aux-fard";
import { CODIGOS_GRAT_REP, dadosGratRep, gratRepAutomatico, planoGratRep, rubricasGratRep } from "@/lib/grat-rep";
import { CODIGOS_GLE, CODIGOS_GR_CMDO, dadosGratMensal, gratMensalAutomatico, planoGratMensal, rubricasGratMensal } from "@/lib/grat-mensal";
import { adicHabAutomatico, CODIGOS_ADIC_HAB, dadosAdicHab, planoAdicHab, RUBRICA_ADIC_HAB, rubricasAdicHab } from "@/lib/adic-hab";
import { adicFeriasAutomatico, CODIGOS_ADIC_FERIAS, dadosAdicFerias, planoAdicFerias, rubricasAdicFerias } from "@/lib/adic-ferias";
import { CODIGOS_INDENIZ_FERIAS, dadosIndenizFerias, indenizFeriasAutomatico, planoIndenizFerias, rubricasIndenizFerias } from "@/lib/indeniz-ferias";

type Supabase = Awaited<ReturnType<typeof sessao>>["supabase"];

export interface ResumoDocumento {
  arquivo: string;
  tipo: "contracheque" | "ficha";
  sistema: "sippes" | "siappes";
  /** "Agosto/2026" (contracheque) ou "2025" (ficha) */
  referencia: string;
  linhas: number;
  conferenciaOk: boolean;
  avisos: string[];
}
export interface Previa {
  erro?: string;
  /** Dados lidos (sem os arquivos), devolvidos ao servidor ao gravar. */
  documentos?: DocumentoExtraido[];
  resumo?: ResumoDocumento[];
  /** Diferenças entre o cabeçalho dos documentos e o cadastro do militar. */
  divergenciasMilitar?: string[];
  dados?: DadosLidos;
  lancamentos?: { ano: number; mes: number; posicao: number; valor: number }[];
  naoUsadas?: { ano: number; codigo: string; descricao: string; natureza: string; total: number }[];
  /** Anos das fichas enviadas (a ficha de um ano substitui a guardada do mesmo ano). */
  cobertura?: string[];
  /** Sem período da dívida ou sem rubricas de receita: nada é preenchido ainda (o motivo, para a tela). */
  pendencia?: string;
}

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Lê os PDFs do formulário (campo "documentos"), reconhecendo contracheque ou ficha. Nada é guardado. */
async function lerArquivos(form: FormData): Promise<DocumentoExtraido[]> {
  const arquivos = form.getAll("documentos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!arquivos.length) throw new Error("Selecione pelo menos um PDF.");
  const lidos: DocumentoExtraido[] = [];
  for (const a of arquivos) {
    if (!a.name.toLowerCase().endsWith(".pdf")) throw new Error(`${a.name} não é PDF.`);
    let docs;
    try {
      docs = await lerDocumentosPdf(new Uint8Array(await a.arrayBuffer()));
    } catch (e) {
      if (e instanceof PdfSemTexto) {
        throw new Error(`${a.name}: o PDF não tem texto, só a imagem da página (foi gerado pela impressora "Microsoft Print to PDF"). Abra o documento no Chrome ou Edge, clique em Imprimir e escolha o destino "Salvar como PDF".`);
      }
      throw new Error(`Não foi possível ler ${a.name}. Envie o contracheque ou a Ficha Financeira (SIPPES ou SIAPPES) em PDF, como baixados do sistema.`);
    }
    // o contracheque serve só para os dados bancários: é isso que precisa estar nele
    const [cc] = docs;
    if (cc?.tipo === "contracheque") {
      const c = cc.contracheque.cabecalho;
      if (!c.banco && !c.conta) throw new Error(`${a.name}: não encontrei os dados bancários (banco, agência e conta).`);
      lidos.push({ arquivo: a.name, tipo: "contracheque", ficha: cc.ficha, contracheque: cc.contracheque });
      continue;
    }
    if (!docs.length || docs.every((d) => !d.ficha.linhas.length)) throw new Error(`${a.name}: não encontrei as linhas de pagamento.`);
    for (const doc of docs) {
      if (!doc.ficha.ano) throw new Error(`${a.name}: não encontrei o ano/mês de referência.`);
      // a ficha do SIAPPES traz vários anos: cada ano vira um documento, identificado pelo ano
      const arquivo = docs.length > 1 ? `${a.name} (${doc.ficha.ano})` : a.name;
      if (doc.ficha.linhas.length) lidos.push({ arquivo, tipo: doc.tipo, ficha: doc.ficha, contracheque: doc.tipo === "contracheque" ? doc.contracheque : undefined });
    }
  }
  // o mesmo ano em duas fichas somaria os valores duas vezes
  const anosFicha = lidos.filter((l) => l.tipo === "ficha").map((l) => l.ficha.ano);
  const repetido = anosFicha.find((ano, i) => anosFicha.indexOf(ano) !== i);
  if (repetido) throw new Error(`A ficha financeira de ${repetido} foi enviada mais de uma vez.`);
  const cpfs = new Set(lidos.map((l) => soDigitos(l.ficha.cabecalho.cpf)).filter(Boolean));
  if (cpfs.size > 1) throw new Error("Os documentos enviados são de militares diferentes (CPFs diferentes).");
  return lidos;
}

/** Só as fichas financeiras entram nos valores recebidos: o contracheque serve para os dados bancários. */
const fichasDoCalculo = (docs: DocumentoExtraido[]): FichaFinanceira[] => docs.filter((d) => d.tipo === "ficha").map((d) => d.ficha);

/** O que volta da tela de revisão: as fichas são conferidas; o contracheque não entra nos valores. */
const documentoValido = (d: DocumentoExtraido) => d.tipo === "contracheque" || fichaValida(d.ficha);

const resumir = (d: DocumentoExtraido): ResumoDocumento => ({
  arquivo: d.arquivo, tipo: d.tipo, sistema: d.ficha.sistema ?? "sippes",
  referencia: d.tipo === "ficha" ? String(d.ficha.ano) : d.contracheque?.mes ? `${MESES[d.contracheque.mes - 1]}/${d.ficha.ano}` : "(mês não lido)",
  linhas: d.ficha.linhas.length, conferenciaOk: d.ficha.conferencias.ok,
  avisos: d.tipo === "contracheque" ? ["Usado só para os dados bancários (os valores vêm das fichas)."] : d.ficha.avisos,
});

const anosDasFichas = (docs: DocumentoExtraido[]) => [...new Set(fichasDoCalculo(docs).map((f) => String(f.ano)))].sort();

function compararMilitar(docs: DocumentoExtraido[], m: Record<string, string | null>) {
  const d = new Set<string>();
  for (const { ficha: { cabecalho: cab } } of docs) {
    if (m.nome && cab.nome && m.nome.trim().toUpperCase() !== cab.nome.trim().toUpperCase()) d.add("nome");
    if (m.cpf && cab.cpf && soDigitos(m.cpf) !== soDigitos(cab.cpf)) d.add("CPF");
    if (m.prec_cp && cab.precCp && soDigitos(m.prec_cp) !== soDigitos(cab.precCp)) d.add("Prec-CP");
    if (m.identidade && cab.identidade && soDigitos(m.identidade) !== soDigitos(cab.identidade)) d.add("identidade");
  }
  return [...d];
}

async function montarPrevia(supabase: Supabase, processoId: string, docs: DocumentoExtraido[]): Promise<Previa> {
  const [{ data: processo }, { data: rubricas }] = await Promise.all([
    supabase.from("processo").select("id, situacao, periodo_inicio, periodo_fim, fichas_lidas, especie_divida, complementos, data_requerimento, militar:militar_id(nome, cpf, prec_cp, identidade)")
      .eq("id", processoId).single(),
    supabase.from("processo_rubrica").select("posicao, codigo, tipo").eq("processo_id", processoId),
  ]);
  if (!processo) return { erro: "Processo não encontrado." };
  if (processo.situacao !== "rascunho") return { erro: "Processo já emitido. Reabra na aba Impressão para alterar." };
  const tabela = await tabelaCorrespondencia(supabase);
  // só receitas, das rubricas escolhidas, no período da dívida (as fichas guardadas + as novas)
  const fichas = mesclarFichasLidas(fichasLidasValidas(processo.fichas_lidas), fichasLidasDosDocumentos(docs));
  const receitas = (rubricas ?? []).filter((r) => r.tipo === "Receita" && r.codigo?.trim());
  const auto = complSalMinAutomatico(processo);
  let lancamentos = receitasDoPeriodo(fichas, rubricas ?? [], tabela, processo.periodo_inicio, processo.periodo_fim);
  let naoUsadas = aplicarCorrespondencia(fichasDoCalculo(docs), receitas, tabela).naoUsadas;
  if (auto) {
    // complemento de salário mínimo: AGA (posição 1) e AR0061 (à direita) no período, como em preencherReceitas
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_COMPL_SAL_MIN.has(l.codigo.trim().toUpperCase()));
    const plano = processo.periodo_inicio && processo.periodo_fim
      ? planoComplSalMin(fichas, processo.periodo_inicio, processo.periodo_fim) : null;
    lancamentos = plano ? [...plano.aga.map((v) => ({ ...v, posicao: 1 })), ...plano.gr.map((v) => ({ ...v, posicao: 2 }))] : [];
  }
  const autoGr = gratRepAutomatico(processo);
  if (autoGr) {
    // Grat Rep: os lançamentos de Grat Rep das fichas só entram quando marcados no quadro de "Lançar valor devido"
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_GRAT_REP.has(l.codigo.trim().toUpperCase()));
    const posicao = rubricasGratRep(rubricas ?? []).posicao ?? 1;
    const plano = processo.periodo_inicio && processo.periodo_fim
      ? planoGratRep({ fichas, inicio: processo.periodo_inicio, fim: processo.periodo_fim, dados: dadosGratRep(processo.complementos), dataRequerimento: processo.data_requerimento, hoje: new Date().toISOString().slice(0, 10) })
      : null;
    lancamentos = plano ? plano.recebidos.map((v) => ({ ...v, posicao })) : [];
  }
  const autoAf = auxFardAutomatico(processo);
  if (autoAf) {
    // Auxílio-fardamento: o recebido é o pagamento ligado ao 2º fato, no quadro de "Lançar valor devido"
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_AUX_FARD.has(l.codigo.trim().toUpperCase()));
    const plano = planoAuxFard({ fichas, dados: dadosAuxFard(processo.complementos), dataRequerimento: processo.data_requerimento, periodoInicio: processo.periodo_inicio, hoje: new Date().toISOString().slice(0, 10) });
    const posicao = rubricasAuxFard(rubricas ?? [], plano.rubrica).posicao ?? 1;
    lancamentos = plano.recebidos.map((v) => ({ ...v, posicao }));
  }
  const autoGm = gratMensalAutomatico(processo);
  if (autoGm) {
    // localidade especial e comando: os lançamentos das fichas só entram quando marcados no quadro de "Lançar valor devido"
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_GLE.has(l.codigo.trim().toUpperCase()) && !CODIGOS_GR_CMDO.has(l.codigo.trim().toUpperCase()));
    const plano = processo.periodo_inicio && processo.periodo_fim
      ? planoGratMensal({ fichas, especie: processo.especie_divida, inicio: processo.periodo_inicio, fim: processo.periodo_fim, dados: dadosGratMensal(processo.complementos), dataRequerimento: processo.data_requerimento, hoje: new Date().toISOString().slice(0, 10) })
      : null;
    const posicao = plano?.rubrica ? rubricasGratMensal(rubricas ?? [], plano.rubrica).posicao ?? 1 : 1;
    lancamentos = plano ? plano.recebidos.map((v) => ({ ...v, posicao })) : [];
  }
  const autoAh = adicHabAutomatico(processo);
  if (autoAh) {
    // Adicional de Habilitação: o recebido (A03) é o adicional pago na ficha, no período
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_ADIC_HAB.has(l.codigo.trim().toUpperCase()));
    const plano = processo.periodo_inicio && processo.periodo_fim
      ? planoAdicHab({ fichas, inicio: processo.periodo_inicio, fim: processo.periodo_fim, dados: dadosAdicHab(processo.complementos), dataRequerimento: processo.data_requerimento, hoje: new Date().toISOString().slice(0, 10) })
      : null;
    const posicao = rubricasAdicHab((rubricas ?? []).map((r) => ({ posicao: r.posicao, codigo: r.codigo ?? "", tipo: r.tipo ?? "" })), [RUBRICA_ADIC_HAB]).posicoes[RUBRICA_ADIC_HAB] ?? 1;
    lancamentos = plano ? (plano.recebidos[RUBRICA_ADIC_HAB] ?? []).map((v) => ({ ...v, posicao })) : [];
  }
  const autoAfe = adicFeriasAutomatico(processo);
  if (autoAfe) {
    // Adicional de Férias: o recebido é o adicional pago ligado às férias, no quadro de "Lançar valor devido"
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_ADIC_FERIAS.has(l.codigo.trim().toUpperCase()));
    const plano = planoAdicFerias({ fichas, dados: dadosAdicFerias(processo.complementos), dataRequerimento: processo.data_requerimento, periodoInicio: processo.periodo_inicio, hoje: new Date().toISOString().slice(0, 10) });
    const posicao = rubricasAdicFerias((rubricas ?? []).map((r) => ({ posicao: r.posicao, codigo: r.codigo ?? "", tipo: r.tipo ?? "" })), plano.rubrica).posicao ?? 1;
    lancamentos = plano.recebidos.map((v) => ({ ...v, posicao }));
  }
  const autoIfe = indenizFeriasAutomatico(processo);
  if (autoIfe) {
    // Indenização de Férias: o recebido é a indenização paga ligada a estas férias, no quadro de "Lançar valor devido"
    naoUsadas = naoUsadas.filter((l) => !CODIGOS_INDENIZ_FERIAS.has(l.codigo.trim().toUpperCase()));
    const plano = planoIndenizFerias({ fichas, dados: dadosIndenizFerias(processo.complementos), dataRequerimento: processo.data_requerimento, periodoInicio: processo.periodo_inicio, periodoFim: processo.periodo_fim, hoje: new Date().toISOString().slice(0, 10) });
    const posicao = rubricasIndenizFerias((rubricas ?? []).map((r) => ({ posicao: r.posicao, codigo: r.codigo ?? "", tipo: r.tipo ?? "" }))).posicao ?? 1;
    lancamentos = plano.recebidos.map((v) => ({ ...v, posicao }));
  }
  const pendencia = !processo.periodo_inicio || !processo.periodo_fim
    ? "O período da dívida ainda não foi informado: as receitas serão preenchidas quando ele for salvo."
    : auto || autoGr || autoAf || autoGm || autoAh || autoAfe || autoIfe ? undefined : !receitas.length ? "Nenhuma rubrica de receita escolhida em Códigos lançamento: as receitas serão preenchidas quando elas forem salvas." : undefined;
  return {
    documentos: docs, resumo: docs.map(resumir), dados: dadosDoFavorecido(docs),
    divergenciasMilitar: compararMilitar(docs, (processo.militar ?? {}) as unknown as Record<string, string | null>),
    lancamentos,
    naoUsadas: naoUsadas.map(({ ano, codigo, descricao, natureza, total }) => ({ ano, codigo, descricao, natureza, total })),
    cobertura: anosDasFichas(docs), pendencia,
  };
}

/** Envia contracheques e/ou fichas de um processo e devolve a prévia (nada é gravado ainda). */
export async function analisarDocumentos(processoId: string, _: Previa | undefined, form: FormData): Promise<Previa> {
  try {
    const { supabase } = await sessao();
    return await montarPrevia(supabase, processoId, await lerArquivos(form));
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

/**
 * Recalcula a prévia com os documentos que sobraram (quando o usuário remove um lido por engano).
 * Os PDFs já foram descartados: usa os dados lidos que voltam da tela, conferindo a forma de cada ficha.
 */
export async function reanalisarDocumentos(processoId: string, docs: DocumentoExtraido[]): Promise<Previa> {
  try {
    if (!docs.length) return {};
    if (!docs.every(documentoValido)) return { erro: "Dados dos documentos inválidos. Envie os PDFs de novo." };
    const { supabase } = await sessao();
    return await montarPrevia(supabase, processoId, docs);
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

/** Guarda os números das fichas (a de um ano substitui a guardada) e refaz as receitas vindas das fichas. */
async function guardarFichas(supabase: Supabase, processoId: string, docs: DocumentoExtraido[]) {
  if (!docs.length || !docs.every(documentoValido)) throw new Error("Dados dos documentos inválidos. Envie os PDFs de novo.");
  const novas = fichasLidasDosDocumentos(docs);
  if (novas.length) {
    const { data: p } = await supabase.from("processo").select("fichas_lidas").eq("id", processoId).single();
    const { error } = await supabase.from("processo")
      .update({ fichas_lidas: mesclarFichasLidas(fichasLidasValidas(p?.fichas_lidas), novas) }).eq("id", processoId);
    if (error) throw new Error(error.message);
  }
  return { ok: true as const, gravados: await preencherReceitas(supabase, processoId), cobertura: anosDasFichas(docs) };
}

/** Confirma a prévia: guarda os números das fichas e preenche as receitas (os PDFs já foram descartados). */
export async function gravarRecebidos(processoId: string, docs: DocumentoExtraido[]) {
  try {
    const { supabase } = await sessao();
    const { data: p } = await supabase.from("processo").select("situacao").eq("id", processoId).maybeSingle();
    if (p?.situacao !== "rascunho") return { erro: "Processo já emitido. Reabra na aba Impressão para alterar." };
    const r = await guardarFichas(supabase, processoId, docs);
    revalidatePath(`/processos/${processoId}`, "layout");
    return r;
  } catch (e) {
    return { erro: (e as Error).message };
  }
}

/** Grava no verso os textos sugeridos pelo cálculo das férias proporcionais (o operador ainda pode editá-los no quadro). */
async function textosIniciaisFerias(supabase: Awaited<ReturnType<typeof sessao>>["supabase"], id: string) {
  const { data: p } = await supabase.from("processo")
    .select("especie_divida, complementos, periodo_inicio, periodo_fim, fichas_lidas, data_requerimento, documento_averbacao, adt_numero, adt_boletim, bi_numero, bi_data, om_averbacao")
    .eq("id", id).maybeSingle();
  if (!p) return;
  const entrada = {
    fichas: fichasLidasValidas(p.fichas_lidas), dataRequerimento: p.data_requerimento, periodoInicio: p.periodo_inicio, periodoFim: p.periodo_fim,
    averbacao: textoBoletim(p), hoje: new Date().toISOString().slice(0, 10),
  };
  const textos = indenizFeriasAutomatico(p)
    ? planoIndenizFerias({ ...entrada, dados: dadosIndenizFerias(p.complementos) }).textos
    : adicFeriasAutomatico(p) ? planoAdicFerias({ ...entrada, dados: dadosAdicFerias(p.complementos) }).textos : null;
  if (!textos?.explicacao) return;
  const complementos: Record<string, unknown> = { ...((p.complementos as object) ?? {}) };
  gravarTextosVerso({ complementos, quadro: {}, sugeridos: textosSugeridos(textos), editados: null, usar: true });
  await supabase.from("processo").update({ complementos }).eq("id", id);
}

/** Peças de texto do processo completo (campo "processo", JSON vindo do navegador), validadas e lidas. */
function lerProcessoDoFormulario(form: FormData, especie: "aux-fard" | "grat-rep" | "adic-hab" | "adic-ferias" | "indeniz-ferias") {
  const bruto = form.get("processo");
  if (typeof bruto !== "string" || !bruto) return null;
  let lista: unknown;
  try { lista = JSON.parse(bruto); } catch { throw new Error("Não foi possível ler as peças do processo."); }
  if (!Array.isArray(lista) || lista.length > 300) throw new Error("Não foi possível ler as peças do processo.");
  const tipos = new Set<TipoPeca>(["ficha", "contracheque", "texto", "imagem", "grande", "ignorada"]);
  const pecas: Peca[] = lista.filter((x): x is Peca => !!x && typeof x === "object" && typeof (x as Peca).nome === "string" && tipos.has((x as Peca).tipo))
    .map((x) => ({ nome: x.nome.slice(0, 300), tipo: x.tipo, texto: typeof x.texto === "string" ? x.texto.slice(0, 30_000) : undefined }));
  return pecas.length ? lerProcesso(pecas, especie) : null;
}

/** Novo processo pelos documentos: cria militar e processo com os dados lidos e guarda os números das fichas. */
export async function criarProcessoDeDocumentos(_: { erro?: string } | undefined, form: FormData): Promise<{ erro?: string }> {
  let destino: string;
  try {
    const { supabase, perfil } = await sessao();
    const omId = await omParaNovoProcesso(supabase, perfil, String(form.get("om_id") ?? "") || null);
    const card = cardNovoCalculo(String(form.get("especie") ?? ""));
    // processo completo (Auxílio-fardamento e Gratificação de Representação): as peças lidas no navegador, para pré-preencher
    const leitura = card?.id === "aux-fard" || card?.id === "grat-rep" || card?.id === "adic-hab" || card?.id === "adic-ferias" || card?.id === "indeniz-ferias" ? lerProcessoDoFormulario(form, card.id) : null;
    const docs = await lerArquivos(form);
    if (!docs.some((d) => d.tipo === "ficha")) {
      return { erro: leitura ? "O processo não tem ficha financeira com texto (as digitalizadas não são lidas): envie também as fichas baixadas do SIPPES ou do SIAPPES." : "Envie pelo menos uma ficha financeira: o contracheque só traz os dados bancários." };
    }
    // contracheque obrigatório, salvo no Auxílio-fardamento e na Grat Rep pelo processo completo (decisões de 25/11/2026:
    // os dados bancários ficam para Informações)
    const contrachequeOpcional = card?.id === "aux-fard" || ((card?.id === "grat-rep" || card?.id === "adic-hab" || card?.id === "adic-ferias" || card?.id === "indeniz-ferias") && !!leitura);
    if (!contrachequeOpcional && !docs.some((d) => d.tipo === "contracheque")) return { erro: "Envie também o contracheque: ele é obrigatório e traz os dados bancários." };
    if (!periodoDosDocumentos(docs)) return { erro: "As fichas financeiras enviadas não têm valores." };
    const dados = dadosDoFavorecido(docs);
    const { data: m, error: e1 } = await supabase.from("militar").insert({
      om_id: omId, nome: dados.nome ?? "(nome não lido)", posto_graduacao: dados.posto_graduacao ?? null, prec_cp: dados.prec_cp ?? null,
      // processo completo: a OMV fica em branco para o operador escolher na lista (como a Situação); o nome nas peças
      // pode diferir do cadastrado (decisão de 26/11/2026)
      identidade: dados.identidade ?? null, cpf: dados.cpf ?? null, om_vinculacao: leitura ? null : dados.om_vinculacao ?? null,
      banco: dados.banco ?? null, agencia: dados.agencia ?? null, conta: dados.conta ?? null,
    }).select("id").single();
    if (e1) return { erro: e1.message };
    // receitas só depois de escolhidas as rubricas e informado o período (preencherReceitas)
    const { data: p, error: e2 } = await supabase.from("processo").insert({
      om_id: omId, militar_id: m.id, periodo_inicio: null, periodo_fim: null, fichas_lidas: fichasLidasDosDocumentos(docs),
      // card escolhido em "Novo cálculo": espécie já definida (em "Demais assuntos", o operador escolhe em Informações)
      especie_divida: card?.especie ?? null,
      complementos: {
        calculoAutomatico: true, calculoAutomaticoGratRep: true, calculoAutomaticoAuxFard: true, calculoAutomaticoGratMensal: true, calculoAutomaticoAdicHab: true,
        calculoAutomaticoAdicFerias: true, calculoAutomaticoIndenizFerias: true,
        ...(leitura?.adicFerias ? { adicFerias: leitura.adicFerias } : {}),
        ...(leitura?.indenizFerias ? { indenizFerias: leitura.indenizFerias } : {}),
        ...(leitura ? { leituraProcesso: { pecas: leitura.pecas, avisos: leitura.avisos } } : {}),
        ...(leitura && card?.id === "aux-fard" ? { auxFard: leitura.auxFard } : {}),
        ...(leitura?.gratRep ? { gratRep: leitura.gratRep } : {}),
        ...(leitura?.adicHab ? { adicHab: leitura.adicHab } : {}),
        // Adicional de Habilitação: análise (memória de cálculo) antes das Informações, só nos processos novos (27/11/2026)
        ...(card?.id === "adic-hab" ? { analiseAdicHab: { pendente: true } } : {}),
      },
      // o que o processo completo trouxe (o operador confere em Informações)
      ...(leitura ? {
        numero: leitura.nup, ano: leitura.ano, data_requerimento: leitura.dataRequerimento,
        periodo_inicio: leitura.periodo?.inicio ?? null, periodo_fim: leitura.periodo?.fim ?? null,
        ...(leitura.averbacao ? { documento_averbacao: leitura.averbacao.documento, bi_numero: leitura.averbacao.numero, bi_data: leitura.averbacao.data } : {}),
      } : {}),
    }).select("id").single();
    if (e2) return { erro: e2.message };
    const { error: e3 } = await inserirRubricasIniciais(supabase, p.id);
    if (e3) return { erro: e3.message };
    // com o período (mês do 2º fato) já lido, a A56/A57 e os valores do quadro entram de uma vez
    if (leitura?.periodo) await preencherReceitas(supabase, p.id);
    // férias proporcionais (Indenização ou Adicional proporcional): explicação e documentos do verso já sugeridos
    if (leitura?.indenizFerias || leitura?.adicFerias?.modo === "proporcional") await textosIniciaisFerias(supabase, p.id);
    // ?conferir=banco: a aba Informações abre o aviso para conferir os dados bancários com o Requerimento
    destino = card?.id === "adic-hab" ? `/processos/${p.id}/analise` : `/processos/${p.id}/dados?conferir=banco`;
  } catch (e) {
    return { erro: (e as Error).message };
  }
  redirect(destino);
}
