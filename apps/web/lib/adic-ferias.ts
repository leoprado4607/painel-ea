/**
 * Cálculo automático da diferença de "Adicional de Férias" (decisão de 30/11/2026). Vale só para os processos criados a
 * partir dessa data (complementos.calculoAutomaticoAdicFerias).
 *
 * Base: Decreto 4.307/2002, art. 80 ("O adicional de férias será pago, antecipadamente, no valor correspondente a um terço
 * da remuneração do mês de início das férias"); MP 2.215-10/2001, art. 2º, II, d. Férias raio-X (20 dias por semestre):
 * 1/3 × 20/30 = 2/9 da remuneração (NR0091/ADX, como no Adicional de Habilitação).
 *
 * - Devido = fração × remuneração do MÊS DE INÍCIO das férias, no posto/graduação devido naquele mês (a promoção que já
 *   vigora no início das férias entra, mesmo que o adicional tenha sido pago antes, no posto anterior).
 * - Remuneração = soldo + adicionais e gratificações mensais da ficha (tempo de serviço, habilitação, permanência,
 *   compensação orgânica, militar, compensação por disponibilidade, localidade especial, representação de comando). Cada
 *   parcela é lida como percentual do soldo da ficha e aplicada ao soldo da tabela (lib/soldos) do posto devido; o
 *   operador pode corrigir o percentual (a compensação por disponibilidade muda com o posto). Salário-família fica fora.
 * - Recebido = adicional de férias pago (NR0092/AD2; raio-X NR0091/ADX), ligado pela data (dois meses antes do início
 *   até o mês seguinte), e os complementos já pagos em atraso (AR/ER/FR0092, AD3, AK1…); o operador confirma.
 * - Fusex e Pensão Militar não incidem sobre o adicional de férias (conferido na ficha de um ST: o Fusex do mês do
 *   pagamento é 3% da remuneração sem o adicional); o IR incide e fica com o CPEx.
 * - Competência: o mês de início das férias, na AD2 (ou ADX), corrigida pela série principal.
 * Conferido em 30/11/2026 com o processo de um ST promovido em 1º/12/2025 (férias em 08/12/2025): R$ 4.147,57 − R$ 3.457,10 = R$ 690,47.
 * Os alertas não bloqueiam a emissão.
 */
import type { FichaLida } from "./receitas";
import { categoriasComSoldo, categoriaSoldo, soldoNaData } from "./soldos";
import type { TextosVerso } from "@/lib/textos-verso";
import { CODIGOS_VERBA, PARCELAS, planoFeriasProporcionais, type DadosFeriasProporcionais, type PlanoFeriasProporcionais } from "./ferias-proporcionais";

export const ESPECIE_ADIC_FERIAS = "Adicional de Férias";
export const RUBRICA_ADIC_FERIAS = "AD2 - ADICIONAL FERIAS";
export const RUBRICA_FERIAS_RX = "ADX - FERIAS RX";

export type TipoFerias = "normal" | "rx";
/** Adicional de férias pago no mês (SIPPES e SIAPPES). */
const PAGO: Record<TipoFerias, Set<string>> = { normal: new Set(["NR0092", "AD2"]), rx: new Set(["NR0091", "ADX"]) };
/** Pagamentos em atraso ou complementos (podem ser o pagamento desta diferença). */
const ATRASADO: Record<TipoFerias, Set<string>> = {
  normal: new Set(["AR0092", "ER0092", "FR0092", "AD3", "AK1"]),
  rx: new Set(["AR0091", "ER0091", "FR0091", "ADW"]),
};
/** Todos os códigos de adicional de férias (a prévia das fichas não os lista como "não usados"). */
export const CODIGOS_ADIC_FERIAS = new Set([...PAGO.normal, ...PAGO.rx, ...ATRASADO.normal, ...ATRASADO.rx, ...CODIGOS_VERBA.adicional]);

export { PARCELAS };

/**
 * O que o operador informa no quadro (complementos.adicFerias). No modo "proporcional" (exclusão do serviço ativo sem
 * gozo: licenciamento do serviço militar inicial, inatividade), valem os campos de lib/ferias-proporcionais.
 */
export interface DadosAdicFerias extends DadosFeriasProporcionais {
  /** "gozo" (padrão): diferença do adicional das férias gozadas; "proporcional": adicional proporcional na exclusão. */
  modo?: "gozo" | "proporcional";
  /** Textos do verso editados pelo operador (lib/textos-verso); sem eles, valem os sugeridos pelo cálculo. */
  textosVerso?: TextosVerso;
  /** Início das férias ("AAAA-MM-DD"), pelo BI da concessão. */
  inicioFerias?: string;
  tipo?: TipoFerias;
  /** Posto/graduação devido no início das férias (id de lib/soldos); vazio: o da ficha do mês. */
  categoria?: string;
  /** Data da promoção que mudou a remuneração (opcional). */
  dataPromocao?: string;
  atoFerias?: string;
  atoPromocao?: string;
  /** Percentual do soldo corrigido pelo operador, por parcela (id de PARCELAS): 45 = 45%. */
  percentuais?: Record<string, number>;
  /** Pagamento das fichas → entra como recebido destas férias ("2025-11-NR0092" → true). Vazio: o sugerido. */
  vinculos?: Record<string, boolean>;
  prescricaoInterrompida?: boolean;
}

export interface Pagamento { ano: number; mes: number; codigo: string; descricao: string; valor: number; chave: string; incluido: boolean; atrasado: boolean }
export interface Parcela { id: string; nome: string; valorFicha: number; percentual: number; corrigido: boolean; devido: number }
export interface Alerta { codigo: string; descricao: string }
export interface PlanoAdicFerias {
  tipo: TipoFerias;
  fracao: number;
  competencia: { ano: number; mes: number } | null;
  /** Mês da ficha de onde vêm os percentuais (o de início, ou o seguinte quando o soldo novo só entrou depois). */
  mesReferencia: { ano: number; mes: number } | null;
  categoria: string | null;
  categoriaSugerida: boolean;
  /** Soldo da tabela do posto devido no início das férias. */
  soldo: number | null;
  parcelas: Parcela[];
  remuneracao: number | null;
  devido: number | null;
  pagamentos: Pagamento[];
  recebido: number;
  /** Posto em que o adicional foi pago (pelo soldo da ficha no mês do pagamento). */
  categoriaPaga: string | null;
  mesPagamento: { ano: number; mes: number } | null;
  diferenca: number | null;
  rubrica: string;
  prescricao: { limite: string; referencia: string } | null;
  devidos: { ano: number; mes: number; valor: number }[];
  recebidos: { ano: number; mes: number; valor: number }[];
  notas: Record<string, string>;
  alertas: Alerta[];
  pendencias: string[];
  textos: { explicacao: string | null; documentos: string[] };
  /** Modo proporcional: o plano das férias proporcionais (os campos acima repetem o essencial dele). */
  proporcional?: PlanoFeriasProporcionais;
}

const k = (ano: number, mes: number) => ano * 12 + mes;
const deK = (n: number) => ({ ano: Math.floor((n - 1) / 12), mes: ((n - 1) % 12) + 1 });
const centavos = (v: number) => Math.round(v * 100) / 100;
const reais = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const mm = (ano: number, mes: number) => `${String(mes).padStart(2, "0")}/${ano}`;
const dataValida = (d: string | undefined | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
const somarAnos = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4, 10)}`;
const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
/** "08 DEZ 25", como nos processos; o dia primeiro sai "1º DEZ 25". */
const dataCurta = (d: string) => `${d.slice(8, 10) === "01" ? "1º" : d.slice(8, 10)} ${MESES_CURTOS[+d.slice(5, 7) - 1]} ${d.slice(2, 4)}`;
const OFICIAIS = new Set(["gen-ex", "gen-div", "gen-bda", "cel", "ten-cel", "maj", "cap", "1-ten", "2-ten", "asp"]);
const AO_POSTO = (id: string) => (OFICIAIS.has(id) ? "ao posto de" : "à graduação de");
const DO_POSTO = (id: string) => (OFICIAIS.has(id) ? "do posto de" : "da graduação de");

/** O processo segue a automação: criado depois da mudança e com a espécie do adicional de férias. */
export function adicFeriasAutomatico(p: { especie_divida?: string | null; complementos?: unknown }): boolean {
  const c = p.complementos as { calculoAutomaticoAdicFerias?: unknown } | null | undefined;
  return p.especie_divida === ESPECIE_ADIC_FERIAS && c?.calculoAutomaticoAdicFerias === true;
}

export function dadosAdicFerias(complementos: unknown): DadosAdicFerias {
  const d = (complementos as { adicFerias?: unknown } | null | undefined)?.adicFerias;
  return d && typeof d === "object" ? (d as DadosAdicFerias) : {};
}

/** Soma, por mês ("ano*12+mes"), dos códigos dados. */
function porMes(fichas: FichaLida[], codigos: Set<string>) {
  const mapa = new Map<number, number>();
  for (const f of fichas)
    for (const l of f.linhas) {
      if (!codigos.has(l.codigo.trim().toUpperCase())) continue;
      l.meses.forEach((v, i) => { if (v) mapa.set(k(f.ano, i + 1), centavos((mapa.get(k(f.ano, i + 1)) ?? 0) + v)); });
    }
  return mapa;
}

/**
 * @param periodoInicio início do período da dívida ("AAAA-MM-DD"): deve ser o mês de início das férias
 * @param averbacao texto do documento de averbação (entra também nos documentos que materializam o direito)
 * @param hoje "AAAA-MM-DD" (data da análise)
 */
export function planoAdicFerias(entrada: {
  fichas: FichaLida[]; dados: DadosAdicFerias; dataRequerimento?: string | null; periodoInicio?: string | null;
  averbacao?: string | null; hoje: string; periodoFim?: string | null;
}): PlanoAdicFerias {
  if (entrada.dados.modo === "proporcional") return doProporcional(entrada);
  const { fichas, dados, hoje } = entrada;
  const tipo: TipoFerias = dados.tipo === "rx" ? "rx" : "normal";
  const fracao = tipo === "rx" ? 2 / 9 : 1 / 3;
  const fracaoTxt = tipo === "rx" ? "2/9" : "1/3";
  const alertas: Alerta[] = [];
  const pendencias: string[] = [];
  const inicio = dataValida(dados.inicioFerias) ? dados.inicioFerias : null;
  if (!inicio) pendencias.push("Informe a data de início das férias (pelo BI da concessão).");
  const competencia = inicio ? { ano: +inicio.slice(0, 4), mes: +inicio.slice(5, 7) } : null;
  const mComp = competencia ? k(competencia.ano, competencia.mes) : null;
  const soldoFicha = porMes(fichas, new Set(PARCELAS[0]!.codigos));

  // posto devido: o informado; sem ele, o da ficha do mês de início (pelo soldo)
  let categoria = categoriaSoldo(dados.categoria)?.id ?? null;
  let categoriaSugerida = false;
  if (!categoria && inicio && mComp !== null) {
    const s = soldoFicha.get(mComp);
    const c = s ? categoriasComSoldo(s, inicio) : [];
    if (c.length === 1) { categoria = c[0]!.id; categoriaSugerida = true; }
  }
  if (!categoria) pendencias.push("Informe o posto/graduação devido no início das férias.");
  const soldo = categoria && inicio ? soldoNaData(categoria, inicio) : null;
  if (categoria && inicio && soldo === null) pendencias.push(`Não há soldo na tabela para ${br(inicio)} (a tabela começa em 2018).`);

  // mês de referência das parcelas: o de início; se o soldo novo só entrou depois (promoção lançada com atraso), o 1º dos
  // dois seguintes que já traz o soldo do posto devido
  let mRef = mComp;
  if (mComp !== null && soldo !== null && soldoFicha.get(mComp) !== soldo) {
    // no mês seguinte o soldo pode já ter outro reajuste (janeiro): compara com a tabela do próprio mês
    const tabelaNoMes = (m: number) => { const x = deK(m); return soldoNaData(categoria, `${x.ano}-${String(x.mes).padStart(2, "0")}-01`); };
    const seguinte = [mComp + 1, mComp + 2].find((m) => soldoFicha.get(m) !== undefined && soldoFicha.get(m) === tabelaNoMes(m));
    if (seguinte) mRef = seguinte;
    else if (soldoFicha.has(mComp)) alertas.push({ codigo: "SOLDO_DIVERGENTE", descricao: `A ficha não traz o soldo de ${categoriaSoldo(categoria)!.nome} (R$ ${reais(soldo)}) no mês de início das férias nem nos dois seguintes: os percentuais lidos podem ser do posto anterior (a compensação por disponibilidade muda com o posto). Confira os percentuais.` });
  }
  if (mComp !== null && !soldoFicha.has(mComp) && mRef === mComp) pendencias.push(`Falta a ficha financeira de ${competencia!.ano} com o mês de início das férias (${mm(competencia!.ano, competencia!.mes)}).`);
  const sRef = mRef !== null ? soldoFicha.get(mRef) ?? null : null;

  // parcelas: percentual do soldo na ficha do mês de referência, aplicado ao soldo da tabela
  const parcelas: Parcela[] = [];
  if (mRef !== null) {
    for (const p of PARCELAS) {
      const valorFicha = porMes(fichas, new Set(p.codigos)).get(mRef) ?? 0;
      const corrigido = p.id !== "soldo" && Number.isFinite(dados.percentuais?.[p.id]);
      if (!valorFicha && !corrigido) continue;
      const percentual = p.id === "soldo" ? 100 : corrigido ? dados.percentuais![p.id]! : sRef ? Math.round((valorFicha / sRef) * 10000) / 100 : 0;
      const base = soldo ?? sRef ?? 0;
      parcelas.push({ id: p.id, nome: p.nome, valorFicha, percentual, corrigido, devido: centavos((base * percentual) / 100) });
    }
  }
  const remuneracao = parcelas.length && (soldo ?? sRef) ? centavos(parcelas.reduce((s, p) => s + p.devido, 0)) : null;
  const devido = remuneracao !== null ? centavos(remuneracao * fracao) : null;

  // adicional de férias já pago, ligado pela data
  const pagamentos: Pagamento[] = [];
  for (const f of fichas)
    for (const l of f.linhas) {
      const codigo = l.codigo.trim().toUpperCase();
      if (!CODIGOS_ADIC_FERIAS.has(codigo)) continue;
      l.meses.forEach((v, i) => {
        if (!v) return;
        const chave = `${f.ano}-${i + 1}-${codigo}`;
        const atual = pagamentos.find((x) => x.chave === chave);
        if (atual) atual.valor = centavos(atual.valor + v);
        else pagamentos.push({ ano: f.ano, mes: i + 1, codigo, descricao: l.descricao, valor: centavos(v), chave, incluido: false, atrasado: ATRASADO.normal.has(codigo) || ATRASADO.rx.has(codigo) });
      });
    }
  pagamentos.sort((a, b) => k(a.ano, a.mes) - k(b.ano, b.mes) || a.codigo.localeCompare(b.codigo));
  // sugestão: o pagamento regular do tipo mais próximo do início (de 2 meses antes ao mês seguinte; o anterior primeiro)
  // e os atrasados do tipo pagos depois dele (até 18 meses do início)
  const regulares = mComp === null ? [] : pagamentos.filter((p) => PAGO[tipo].has(p.codigo) && k(p.ano, p.mes) >= mComp - 2 && k(p.ano, p.mes) <= mComp + 1);
  const escolhido = regulares.filter((p) => k(p.ano, p.mes) <= mComp!).at(-1) ?? regulares[0];
  const sugerido = (p: Pagamento) => p === escolhido
    || (mComp !== null && ATRASADO[tipo].has(p.codigo) && k(p.ano, p.mes) >= (escolhido ? k(escolhido.ano, escolhido.mes) : mComp - 2) && k(p.ano, p.mes) <= mComp + 18);
  const vinculos = dados.vinculos ?? {};
  const temVinculo = Object.keys(vinculos).length > 0;
  for (const p of pagamentos) p.incluido = temVinculo ? vinculos[p.chave] === true : sugerido(p);
  if (!temVinculo && pagamentos.some((p) => p.incluido)) pendencias.push("Confirme quais pagamentos de adicional de férias das fichas são destas férias (a ligação foi sugerida pelas datas).");
  const incluidos = pagamentos.filter((p) => p.incluido);
  const recebido = centavos(incluidos.reduce((s, p) => s + p.valor, 0));
  const regularPago = incluidos.find((p) => PAGO[tipo].has(p.codigo)) ?? null;
  const mesPagamento = regularPago ? { ano: regularPago.ano, mes: regularPago.mes } : null;
  if (inicio && !regularPago) {
    alertas.push({ codigo: "PAGAMENTO_AUSENTE", descricao: `Nenhum adicional de férias (${[...PAGO[tipo]].join("/")}) ligado a estas férias entre ${mm(deK(mComp! - 2).ano, deK(mComp! - 2).mes)} e ${mm(deK(mComp! + 1).ano, deK(mComp! + 1).mes)}: confira o mês do pagamento (sem ele, o devido é integral).` });
  }
  for (const p of incluidos.filter((x) => x.atrasado)) {
    alertas.push({ codigo: "COMPLEMENTO_PAGO", descricao: `${p.codigo} de R$ ${reais(p.valor)} em ${mm(p.ano, p.mes)} entrou como recebido (pode ser o pagamento desta diferença em folha): confira.` });
  }
  for (const p of pagamentos.filter((x) => x.atrasado && !x.incluido && mComp !== null && k(x.ano, x.mes) >= mComp - 2)) {
    alertas.push({ codigo: "POSSIVEL_DUPLICIDADE", descricao: `${p.codigo} de R$ ${reais(p.valor)} em ${mm(p.ano, p.mes)} não foi ligado a estas férias: pode ser o pagamento desta diferença.` });
  }

  // posto em que foi pago e conferência do valor pago (fração da remuneração do mês do pagamento)
  let categoriaPaga: string | null = null;
  if (regularPago) {
    const mPago = k(regularPago.ano, regularPago.mes);
    const s = soldoFicha.get(mPago);
    const c = s ? categoriasComSoldo(s, `${regularPago.ano}-${String(regularPago.mes).padStart(2, "0")}-15`) : [];
    if (c.length === 1) categoriaPaga = c[0]!.id;
    const basePaga = PARCELAS.reduce((soma, p) => soma + (porMes(fichas, new Set(p.codigos)).get(mPago) ?? 0), 0);
    if (basePaga > 0 && Math.abs(regularPago.valor - basePaga * fracao) > 0.05) {
      alertas.push({ codigo: "PAGO_NAO_CONFERE", descricao: `O adicional pago em ${mm(regularPago.ano, regularPago.mes)} (R$ ${reais(regularPago.valor)}) não é ${fracaoTxt} da remuneração daquele mês na ficha (R$ ${reais(centavos(basePaga))} → R$ ${reais(centavos(basePaga * fracao))}): confira as parcelas e o tipo de férias.` });
    }
  }

  const diferenca = devido !== null ? centavos(devido - recebido) : null;
  if (diferenca !== null && diferenca <= 0) alertas.push({ codigo: "SEM_DIFERENCA", descricao: `O recebido (R$ ${reais(recebido)}) cobre o devido (R$ ${reais(devido!)}): não há diferença.` });

  // promoção e início das férias
  if (dataValida(dados.dataPromocao) && inicio && dados.dataPromocao > inicio) {
    alertas.push({ codigo: "PROMOCAO_POSTERIOR", descricao: `A promoção (${br(dados.dataPromocao)}) é posterior ao início das férias (${br(inicio)}): o adicional era devido no posto anterior (art. 80: remuneração do mês de início).` });
  }

  // DEA, período e prescrição (5 anos do início das férias, até o requerimento)
  if (competencia && competencia.ano >= +hoje.slice(0, 4)) {
    alertas.push({ codigo: "NAO_E_DEA", descricao: `A competência (${mm(competencia.ano, competencia.mes)}) é do exercício corrente: o pagamento é em folha, não por DEA.` });
  }
  if (entrada.periodoInicio && competencia && (+entrada.periodoInicio.slice(0, 4) !== competencia.ano || +entrada.periodoInicio.slice(5, 7) !== competencia.mes)) {
    alertas.push({ codigo: "DIVERGENCIA_COMPETENCIA", descricao: `O período da dívida (Informações) começa em ${mm(+entrada.periodoInicio.slice(0, 4), +entrada.periodoInicio.slice(5, 7))}, mas o mês de início das férias é ${mm(competencia.ano, competencia.mes)}: salve o quadro para ajustar.` });
  }
  let prescricao: PlanoAdicFerias["prescricao"] = null;
  if (inicio) {
    const limite = somarAnos(inicio, 5);
    const referencia = dataValida(entrada.dataRequerimento) ? entrada.dataRequerimento : hoje;
    prescricao = { limite, referencia };
    if (referencia > limite) {
      if (dados.prescricaoInterrompida) pendencias.push(`Pedido depois do limite da prescrição (${br(limite)}), com interrupção informada: confira o ato que interrompeu.`);
      else alertas.push({ codigo: "PRESCRITO", descricao: `O pedido (${br(referencia)}) é posterior ao limite da prescrição (${br(limite)}, 5 anos do início das férias): sugere-se indeferir.` });
    }
  }
  const anoAtual = +hoje.slice(0, 4);
  if (!fichas.some((f) => f.ano === anoAtual)) alertas.push({ codigo: "FICHA_AUSENTE", descricao: `Falta a ficha financeira de ${anoAtual} (ano corrente), para conferir se o CPEx já pagou a diferença.` });
  if (competencia && !fichas.some((f) => f.ano === competencia.ano)) alertas.push({ codigo: "FICHA_AUSENTE", descricao: `Falta a ficha financeira de ${competencia.ano} (ano do início das férias).` });
  if (!dados.atoFerias?.trim()) alertas.push({ codigo: "ATO_FERIAS_AUSENTE", descricao: "Informe o BI da concessão das férias (nº e data)." });

  const rubrica = tipo === "rx" ? RUBRICA_FERIAS_RX : RUBRICA_ADIC_FERIAS;
  const devidos = devido !== null && competencia ? [{ ...competencia, valor: devido }] : [];
  const recebidos = competencia && recebido > 0 ? [{ ...competencia, valor: recebido }] : [];
  const nomeCat = categoria ? categoriaSoldo(categoria)!.nome : null;
  const notas: Record<string, string> = {};
  if (devido !== null && competencia && inicio) {
    notas[`${competencia.ano}-${competencia.mes}`] = `Adicional de férias (art. 80 do Dec 4.307/2002): ${fracaoTxt} × R$ ${reais(remuneracao!)} (remuneração${nomeCat ? ` de ${nomeCat}` : ""} no mês de início das férias, ${br(inicio)}) = R$ ${reais(devido)}; recebido R$ ${reais(recebido)}${mesPagamento ? ` (pago em ${mm(mesPagamento.ano, mesPagamento.mes)})` : ""}; diferença R$ ${reais(diferenca!)}.`;
  }

  // textos do verso
  let explicacao: string | null = null;
  if (inicio) {
    const promo = dataValida(dados.dataPromocao) && dados.dataPromocao <= inicio ? dados.dataPromocao : null;
    const pagoEm = mesPagamento ? `em ${MESES_CURTOS[mesPagamento.mes - 1]}/${mesPagamento.ano}` : "";
    const rx = tipo === "rx" ? " (férias de raio-X, 2/9 da remuneração)" : "";
    const regra = `quando deveria corresponder a ${tipo === "rx" ? "2/9" : "um terço"} da remuneração do mês de início das férias (art. 80 do Decreto nº 4.307/2002)`;
    if (promo && categoria) {
      const anterior = categoriaPaga && categoriaPaga !== categoria ? categoriaSoldo(categoriaPaga)!.nome : null;
      explicacao = `O militar foi promovido em ${dataCurta(promo)} ${AO_POSTO(categoria)} ${nomeCat} e entrou em gozo de férias em ${dataCurta(inicio)}${rx}. O adicional de férias foi pago antecipadamente ${pagoEm}${anterior ? ` com base na remuneração ${DO_POSTO(categoriaPaga!)} ${anterior}` : " com base na remuneração anterior à promoção"}, ${regra}, já ${OFICIAIS.has(categoria) ? "no novo posto" : "na nova graduação"}.`;
    } else {
      explicacao = `O militar entrou em gozo de férias em ${dataCurta(inicio)}${rx}. O adicional de férias foi pago antecipadamente ${pagoEm} com base em remuneração inferior à do mês de início das férias, ${regra}.`;
    }
    explicacao = explicacao.replace(/ {2,}/g, " ").replace(" ,", ",");
  }
  const averbacao = entrada.averbacao?.trim().slice(0, 100);
  const documentos = [dados.atoPromocao?.trim().slice(0, 100), dados.atoFerias?.trim().slice(0, 100), averbacao]
    .filter((x, i, l): x is string => !!x && l.indexOf(x) === i);

  return {
    tipo, fracao, competencia, mesReferencia: mRef !== null ? deK(mRef) : null, categoria, categoriaSugerida, soldo, parcelas,
    remuneracao, devido, pagamentos, recebido, categoriaPaga, mesPagamento, diferenca, rubrica, prescricao, devidos, recebidos,
    notas, alertas, pendencias, textos: { explicacao, documentos },
  };
}

/** Modo proporcional: o plano comum (lib/ferias-proporcionais) na forma do plano do adicional. */
function doProporcional(entrada: Parameters<typeof planoAdicFerias>[0]): PlanoAdicFerias {
  const p = planoFeriasProporcionais({ ...entrada, verba: "adicional" });
  return {
    tipo: "normal", fracao: p.fracao, competencia: p.competencia, mesReferencia: p.mesReferencia, categoria: p.categoria,
    categoriaSugerida: p.categoriaSugerida, soldo: p.soldo, parcelas: p.parcelas, remuneracao: p.remuneracao, devido: p.devido,
    pagamentos: p.pagamentos.map((x) => ({ ...x, atrasado: false })), recebido: p.recebido, categoriaPaga: null, mesPagamento: null,
    diferenca: p.diferenca, rubrica: RUBRICA_ADIC_FERIAS, prescricao: p.prescricao, devidos: p.devidos, recebidos: p.recebidos,
    notas: p.notas, alertas: p.alertas, pendencias: p.pendencias, textos: p.textos, proporcional: p,
  };
}

interface Rubrica { posicao: number; codigo: string; tipo: string }
const ULTIMA_RECEITA = 6;

/** AD2 ou ADX (Receita): a que já houver, a posição 1 vazia ou a 1ª receita vazia. */
export function rubricasAdicFerias(rubricas: Rubrica[], codigo: string) {
  const lista = rubricas.map((r) => ({ ...r, codigo: r.codigo ?? "" }));
  const prefixo = codigo.slice(0, 4);
  const existente = lista.find((r) => r.codigo.trim().toUpperCase().startsWith(prefixo));
  if (existente) return { mudadas: existente.tipo === "Receita" ? [] : [{ ...existente, tipo: "Receita" }], posicao: existente.posicao };
  const vazia = lista.find((r) => r.posicao === 1 && !r.codigo.trim()) ?? lista.find((r) => r.posicao <= ULTIMA_RECEITA && !r.codigo.trim());
  return vazia ? { mudadas: [{ ...vazia, codigo, tipo: "Receita" }], posicao: vazia.posicao } : { mudadas: [], posicao: null };
}
