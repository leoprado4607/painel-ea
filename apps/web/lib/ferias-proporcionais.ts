/**
 * Férias proporcionais e não gozadas na exclusão do serviço ativo (decisão de 30/11/2026): base comum do Adicional de
 * Férias no modo "proporcional" (lib/adic-ferias) e da Indenização de Férias (lib/indeniz-ferias). O CPEx exige um
 * protocolo para cada verba (DIEx 299-ASSEJUR/SSEF/SEF, item 11): AD2 (saque AEL) e A94 (saque A98).
 *
 * Base legal:
 * - Lei 4.375/1964, art. 63-A (Lei 13.954/2019): os convocados, inclusive no serviço militar obrigatório, têm direito a
 *   férias; DIEx 131-ASSE1/SSEF/SEF, de 13 ABR 21 (Sd EV licenciados na 1ª e 2ª baixas) e DIEx 299-ASSEJUR/SSEF/SEF, de
 *   29 MAIO 23 (também os licenciados antes da lei, CPOR/NPOR e MFDV).
 * - Decreto 4.307/2002, art. 80, § 1º: o excluído (reserva, reforma, demissão, licenciamento) recebe o adicional do período
 *   a que tiver direito e do incompleto, na proporção de 1/12 por mês de efetivo serviço ou fração de 15 dias; MP
 *   2.215-10/2001, art. 9º, II e § 1º (a fração igual ou superior a quinze dias é mês integral).
 * - Base: a última remuneração percebida, referente a um mês de efetivo trabalho (PARECER 0763/2024/CONJUR-EB, DIEx
 *   373-APG 8/APG Sub Ch/APG Ch, de 22 DEZ 24): o mês anterior ao da exclusão (ou o próprio, se ela é no último dia). As
 *   parcelas são as mesmas do adicional de férias (soldo e adicionais/gratificações mensais), sem salário-família,
 *   auxílios nem a Grat Rep eventual.
 * - Direito por forma de desligamento (quadro "Formas de licenciamento e seus efeitos pecuniários", 08/04/2025):
 *   licenciamento (término, a pedido, conveniência, revogação, concurso), inatividade e falecimento (pago aos sucessores):
 *   adicional e indenização; desincorporação: só a indenização; anulação de incorporação, a bem da disciplina e deserção:
 *   nenhum (Parecer 00475/2022/CONJUR-MD; DIEx 1479-APG 8; DIEx 597-ASSE1/SSEF/SEF).
 * - Alertas pela ficha: soldo regular depois do mês da exclusão (o militar seguiu no serviço) e verba já paga.
 * - Prescrição: 5 anos da exclusão (DIEx 299, item 7).
 * - Competência: o mês da exclusão; período da dívida: do início do período aquisitivo à data da exclusão.
 * Conferido com o caso de um Sd EV (1º MAR 20 a 13 JAN 21): 10/12 de R$ 1.131,90 = R$ 943,25 e 1/3 = R$ 314,42.
 */
import type { FichaLida } from "./receitas";
import { categoriasComSoldo, categoriaSoldo, soldoNaData } from "./soldos";
import type { TextosVerso } from "@/lib/textos-verso";

/** Parcelas da remuneração (soldo primeiro), as mesmas do adicional de férias. */
export const PARCELAS: { id: string; nome: string; codigos: string[] }[] = [
  { id: "soldo", nome: "Soldo", codigos: ["NR0001", "A01"] },
  { id: "tempo", nome: "Adicional de tempo de serviço", codigos: ["NR0002", "A02"] },
  { id: "habilitacao", nome: "Adicional de habilitação", codigos: ["NR0003", "A03"] },
  { id: "permanencia", nome: "Adicional de permanência", codigos: ["NR0004", "A04"] },
  { id: "loc-a", nome: "Gratificação de localidade especial A", codigos: ["NR0007", "A07"] },
  { id: "loc-b", nome: "Gratificação de localidade especial B", codigos: ["NR0008", "A08"] },
  { id: "corg-rx", nome: "Compensação orgânica (raio-X)", codigos: ["NR0009", "A09"] },
  { id: "corg-pqdt", nome: "Compensação orgânica (paraquedista)", codigos: ["NR0010", "A10"] },
  { id: "corg-outras", nome: "Compensação orgânica (outras)", codigos: ["A11", "A12", "A13"] },
  { id: "militar", nome: "Adicional militar", codigos: ["NR0014", "A14"] },
  { id: "rep-cmdo", nome: "Gratificação de representação de comando", codigos: ["A16"] },
  { id: "disponibilidade", nome: "Adicional de compensação por disponibilidade militar", codigos: ["NR0170", "AL0"] },
];

export type Verba = "adicional" | "indenizacao";
export type MotivoExclusao = "licenciamento" | "inatividade" | "falecimento" | "desincorporacao" | "anulacao" | "outro";
export const MOTIVOS: { id: MotivoExclusao; nome: string }[] = [
  { id: "licenciamento", nome: "Licenciamento" },
  { id: "inatividade", nome: "Inatividade (reserva/reforma)" },
  { id: "falecimento", nome: "Falecimento (sucessores)" },
  { id: "desincorporacao", nome: "Desincorporação" },
  { id: "anulacao", nome: "Anulação de incorporação" },
  { id: "outro", nome: "Outra exclusão" },
];
const motivoValido = (m: unknown): MotivoExclusao => (MOTIVOS.some((x) => x.id === m) ? (m as MotivoExclusao) : "licenciamento");
/** Verbas devidas em cada forma de desligamento. */
const DIREITO: Record<MotivoExclusao, Record<Verba, boolean>> = {
  licenciamento: { adicional: true, indenizacao: true }, inatividade: { adicional: true, indenizacao: true },
  falecimento: { adicional: true, indenizacao: true }, outro: { adicional: true, indenizacao: true },
  desincorporacao: { adicional: false, indenizacao: true }, anulacao: { adicional: false, indenizacao: false },
};

/** Pagamentos que podem ser estas férias (proporcionais, não gozadas ou complementos). */
export const CODIGOS_VERBA: Record<Verba, Set<string>> = {
  adicional: new Set(["NR0092", "AD2", "AD3", "AK1", "AF3", "AF5", "BD1", "BD2", "AR0092", "ER0092", "FR0092", "AR0096", "ER0096", "FR0096", "AR0088", "FR0088"]),
  indenizacao: new Set(["A92", "A94", "AF4", "AF6", "B94", "B96", "AR0094", "ER0094", "FR0094", "AR0089", "FR0089"]),
};

/** O que o operador informa (complementos.adicFerias no modo proporcional, ou complementos.indenizFerias). */
export interface DadosFeriasProporcionais {
  textosVerso?: TextosVerso;
  /** Início do período aquisitivo ("AAAA-MM-DD"): a incorporação, no serviço militar inicial. */
  inicioPeriodo?: string;
  /** Data da exclusão (licenciamento, transferência para a inatividade…). */
  dataExclusao?: string;
  motivo?: MotivoExclusao;
  /** Excluído a bem da disciplina ou por deserção: sem direito. */
  exclusaoDisciplinar?: boolean;
  /** Posto/graduação da última remuneração (id de lib/soldos); vazio: o da ficha. */
  categoria?: string;
  /** Meses proporcionais corrigidos pelo operador (0 a 11); vazio: os contados pelas datas. */
  meses?: number;
  /** Períodos (anos) integrais não gozados e não indenizados, além do proporcional. */
  periodosIntegrais?: number;
  atoIncorporacao?: string;
  atoExclusao?: string;
  /** Documento que reconheceu o direito (vazio: o DIEx 131-SEF, no licenciamento). */
  atoDireito?: string;
  percentuais?: Record<string, number>;
  vinculos?: Record<string, boolean>;
  prescricaoInterrompida?: boolean;
}

export interface Pagamento { ano: number; mes: number; codigo: string; descricao: string; valor: number; chave: string; incluido: boolean }
export interface Parcela { id: string; nome: string; valorFicha: number; percentual: number; corrigido: boolean; devido: number }
export interface Alerta { codigo: string; descricao: string }
export interface PlanoFeriasProporcionais {
  verba: Verba;
  /** 1/3 no adicional; 1 na indenização. */
  fracao: number;
  inicio: string | null;
  fim: string | null;
  /** Meses inteiros e dias restantes entre o início e a exclusão. */
  contagem: { meses: number; dias: number } | null;
  /** Meses proporcionais usados (contados ou corrigidos), de 0 a 11. */
  meses: number | null;
  periodosIntegrais: number;
  competencia: { ano: number; mes: number } | null;
  /** Mês da última remuneração (base). */
  mesReferencia: { ano: number; mes: number } | null;
  categoria: string | null;
  categoriaSugerida: boolean;
  soldo: number | null;
  parcelas: Parcela[];
  remuneracao: number | null;
  devido: number | null;
  pagamentos: Pagamento[];
  recebido: number;
  diferenca: number | null;
  prescricao: { limite: string; referencia: string } | null;
  devidos: { ano: number; mes: number; valor: number }[];
  recebidos: { ano: number; mes: number; valor: number }[];
  notas: Record<string, string>;
  alertas: Alerta[];
  pendencias: string[];
  textos: { explicacao: string | null; documentos: string[] };
}

export const k = (ano: number, mes: number) => ano * 12 + mes;
export const deK = (n: number) => ({ ano: Math.floor((n - 1) / 12), mes: ((n - 1) % 12) + 1 });
export const centavos = (v: number) => Math.round(v * 100) / 100;
const reais = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const mm = (ano: number, mes: number) => `${String(mes).padStart(2, "0")}/${ano}`;
export const dataValida = (d: string | undefined | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const dataCurta = (d: string) => `${d.slice(8, 10) === "01" ? "1º" : d.slice(8, 10)} ${MESES_CURTOS[+d.slice(5, 7) - 1]} ${d.slice(2, 4)}`;
const EXTENSO = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze"];

/** Soma, por mês ("ano*12+mes"), dos códigos dados. */
export function porMes(fichas: FichaLida[], codigos: Set<string>) {
  const mapa = new Map<number, number>();
  for (const f of fichas)
    for (const l of f.linhas) {
      if (!codigos.has(l.codigo.trim().toUpperCase())) continue;
      l.meses.forEach((v, i) => { if (v) mapa.set(k(f.ano, i + 1), centavos((mapa.get(k(f.ano, i + 1)) ?? 0) + v)); });
    }
  return mapa;
}

const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Mesma data n meses depois (dia limitado ao fim do mês). */
function somarMeses(d: string, n: number) {
  const a = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n, dia = +d.slice(8, 10);
  const ano = a + Math.floor(m / 12), mes = ((m % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return iso(Date.UTC(ano, mes, Math.min(dia, ultimo)));
}

/** Meses inteiros de efetivo serviço entre as datas (inclusive) e os dias que sobram. */
export function contarMeses(inicio: string, fim: string): { meses: number; dias: number } {
  if (fim < inicio) return { meses: 0, dias: 0 };
  let meses = 0;
  while (utc(somarMeses(inicio, meses + 1)) - 86_400_000 <= utc(fim)) meses++;
  const dias = Math.round((utc(fim) - utc(somarMeses(inicio, meses))) / 86_400_000) + 1;
  return { meses, dias: Math.max(0, dias) };
}

/** Meses que contam: os inteiros e a fração igual ou superior a 15 dias (MP 2.215-10, art. 9º, § 1º). */
export const mesesContados = (c: { meses: number; dias: number }) => c.meses + (c.dias >= 15 ? 1 : 0);

const ultimoDiaDoMes = (d: string) => +d.slice(8, 10) === new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();

/**
 * @param averbacao texto do documento de averbação (entra também nos documentos que materializam o direito)
 * @param hoje "AAAA-MM-DD" (data da análise)
 */
export function planoFeriasProporcionais(entrada: {
  verba: Verba; fichas: FichaLida[]; dados: DadosFeriasProporcionais; dataRequerimento?: string | null;
  periodoInicio?: string | null; periodoFim?: string | null; averbacao?: string | null; hoje: string;
}): PlanoFeriasProporcionais {
  const { verba, fichas, dados, hoje } = entrada;
  const fracao = verba === "adicional" ? 1 / 3 : 1;
  const alertas: Alerta[] = [];
  const pendencias: string[] = [];
  const motivo = motivoValido(dados.motivo);
  const inicio = dataValida(dados.inicioPeriodo) ? dados.inicioPeriodo : null;
  const fim = dataValida(dados.dataExclusao) ? dados.dataExclusao : null;
  if (!inicio) pendencias.push(motivo === "licenciamento" ? "Informe a data de incorporação (início do período aquisitivo)." : "Informe o início do período aquisitivo das férias não gozadas.");
  if (!fim) pendencias.push("Informe a data da exclusão do serviço ativo (licenciamento, inatividade…).");
  if (inicio && fim && fim < inicio) pendencias.push("A data da exclusão é anterior ao início do período.");

  // meses proporcionais
  const contagem = inicio && fim && fim >= inicio ? contarMeses(inicio, fim) : null;
  const periodosIntegrais = Math.max(0, Math.floor(dados.periodosIntegrais ?? 0));
  // até 12 meses contados (11 meses e fração de 15 dias = 12/12, o período inteiro do serviço militar inicial); acima
  // disso, só os meses do período aquisitivo em curso (os períodos completos são informados à parte)
  let mesesPelasDatas = contagem ? mesesContados(contagem) : null;
  if (mesesPelasDatas !== null && mesesPelasDatas > 12) {
    alertas.push({ codigo: "PERIODO_INTEGRAL", descricao: `O período tem ${mesesPelasDatas} meses: confira se as férias dos períodos completos foram gozadas (informe os não gozados em "Períodos integrais") e, de preferência, use como início o do período aquisitivo em curso.` });
    mesesPelasDatas = ((mesesPelasDatas - 1) % 12) + 1;
  }
  const corrigido = Number.isFinite(dados.meses) && dados.meses! >= 0 && dados.meses! <= 12;
  const meses = corrigido ? Math.round(dados.meses!) : mesesPelasDatas;
  if (corrigido && mesesPelasDatas !== null && meses !== mesesPelasDatas) {
    alertas.push({ codigo: "MESES_CORRIGIDOS", descricao: `Os meses foram corrigidos para ${meses} (pelas datas: ${mesesPelasDatas}).` });
  }
  const competencia = fim ? { ano: +fim.slice(0, 4), mes: +fim.slice(5, 7) } : null;

  // mês da última remuneração: o anterior ao da exclusão (o próprio, se ela é no último dia); sem ficha nele, o mais
  // recente dos três anteriores com soldo
  const soldoFicha = porMes(fichas, new Set(PARCELAS[0]!.codigos));
  let mRef: number | null = null;
  if (fim) {
    const alvo = k(competencia!.ano, competencia!.mes) - (ultimoDiaDoMes(fim) ? 0 : 1);
    mRef = [alvo, alvo - 1, alvo - 2, alvo - 3].find((m) => soldoFicha.has(m)) ?? null;
    if (mRef === null) pendencias.push(`Falta a ficha financeira com a última remuneração (${mm(deK(alvo).ano, deK(alvo).mes)}).`);
    else if (mRef !== alvo) alertas.push({ codigo: "MES_REFERENCIA", descricao: `Sem soldo na ficha de ${mm(deK(alvo).ano, deK(alvo).mes)}: a base é a remuneração de ${mm(deK(mRef).ano, deK(mRef).mes)}. Confira.` });
  }
  const ref = mRef !== null ? deK(mRef) : null;
  const dataRef = ref ? `${ref.ano}-${String(ref.mes).padStart(2, "0")}-15` : null;
  const sRef = mRef !== null ? soldoFicha.get(mRef) ?? null : null;

  // posto/graduação: o informado; sem ele, o da ficha (pelo soldo do mês de referência)
  let categoria = categoriaSoldo(dados.categoria)?.id ?? null;
  let categoriaSugerida = false;
  if (!categoria && sRef && dataRef) {
    const c = categoriasComSoldo(sRef, dataRef);
    if (c.length >= 1) { categoria = c.find((x) => x.id === "sd-ev")?.id ?? c[0]!.id; categoriaSugerida = true; }
  }
  const soldoTabela = categoria && dataRef ? soldoNaData(categoria, dataRef) : null;
  const soldo = soldoTabela ?? sRef;
  if (!categoria && sRef) pendencias.push("Informe o posto/graduação da última remuneração (o soldo da ficha não está na tabela).");
  if (soldoTabela !== null && sRef !== null && soldoTabela !== sRef) {
    alertas.push({ codigo: "SOLDO_DIVERGENTE", descricao: `O soldo da ficha em ${mm(ref!.ano, ref!.mes)} (R$ ${reais(sRef)}) difere do da tabela de ${categoriaSoldo(categoria)!.nome} (R$ ${reais(soldoTabela)}): vale o da tabela (mês incompleto ou posto diferente). Confira.` });
  }

  const parcelas: Parcela[] = [];
  if (mRef !== null) {
    for (const p of PARCELAS) {
      const valorFicha = porMes(fichas, new Set(p.codigos)).get(mRef) ?? 0;
      const corr = p.id !== "soldo" && Number.isFinite(dados.percentuais?.[p.id]);
      if (!valorFicha && !corr) continue;
      const percentual = p.id === "soldo" ? 100 : corr ? dados.percentuais![p.id]! : sRef ? Math.round((valorFicha / sRef) * 10000) / 100 : 0;
      parcelas.push({ id: p.id, nome: p.nome, valorFicha, percentual, corrigido: corr, devido: centavos(((soldo ?? 0) * percentual) / 100) });
    }
  }
  const remuneracao = parcelas.length && soldo ? centavos(parcelas.reduce((s, p) => s + p.devido, 0)) : null;
  const avos = meses !== null ? periodosIntegrais * 12 + meses : null;
  const devido = remuneracao !== null && avos !== null ? centavos(remuneracao * fracao * avos / 12) : null;

  // pagamentos desta verba nas fichas, do início do período até 18 meses depois da exclusão (o operador confirma)
  const codigos = CODIGOS_VERBA[verba];
  const pagamentos: Pagamento[] = [];
  for (const f of fichas)
    for (const l of f.linhas) {
      const codigo = l.codigo.trim().toUpperCase();
      if (!codigos.has(codigo)) continue;
      l.meses.forEach((v, i) => {
        if (!v) return;
        const chave = `${f.ano}-${i + 1}-${codigo}`;
        const atual = pagamentos.find((x) => x.chave === chave);
        if (atual) atual.valor = centavos(atual.valor + v);
        else pagamentos.push({ ano: f.ano, mes: i + 1, codigo, descricao: l.descricao, valor: centavos(v), chave, incluido: false });
      });
    }
  pagamentos.sort((a, b) => k(a.ano, a.mes) - k(b.ano, b.mes) || a.codigo.localeCompare(b.codigo));
  const mIni = inicio ? k(+inicio.slice(0, 4), +inicio.slice(5, 7)) : null;
  const mFim = competencia ? k(competencia.ano, competencia.mes) : null;
  const sugerido = (p: Pagamento) => mIni !== null && mFim !== null && k(p.ano, p.mes) >= mIni && k(p.ano, p.mes) <= mFim + 18;
  const vinculos = dados.vinculos ?? {};
  const temVinculo = Object.keys(vinculos).length > 0;
  for (const p of pagamentos) p.incluido = temVinculo ? vinculos[p.chave] === true : sugerido(p);
  if (!temVinculo && pagamentos.some((p) => p.incluido)) pendencias.push(`Confirme quais pagamentos das fichas são ${verba === "adicional" ? "o adicional destas férias" : "a indenização destas férias"} (a ligação foi sugerida pelas datas).`);
  const recebido = centavos(pagamentos.filter((p) => p.incluido).reduce((s, p) => s + p.valor, 0));
  const diferenca = devido !== null ? centavos(devido - recebido) : null;
  if (diferenca !== null && diferenca <= 0) alertas.push({ codigo: "SEM_DIFERENCA", descricao: `O recebido (R$ ${reais(recebido)}) cobre o devido (R$ ${reais(devido!)}): não há diferença.` });

  if (dados.exclusaoDisciplinar) alertas.push({ codigo: "SEM_DIREITO", descricao: "Excluído a bem da disciplina ou por deserção: sem direito às férias proporcionais (Parecer nº 00475/2022/CONJUR-MD/CGU/AGU). Sugere-se indeferir." });
  else if (!DIREITO[motivo][verba]) {
    alertas.push({ codigo: "SEM_DIREITO", descricao: motivo === "anulacao"
      ? "Anulação de incorporação: sem direito ao adicional nem à indenização de férias (sem amparo no § 1º do art. 80 do Decreto nº 4.307/2002). Sugere-se indeferir."
      : "Desincorporação: há direito só à indenização de férias, não ao adicional (sem amparo no § 1º do art. 80 do Decreto nº 4.307/2002). Sugere-se indeferir este processo." });
  }

  // a ficha mostra o militar no serviço depois da exclusão (soldo regular nos meses seguintes): engajou, foi reincluído
  // ou a data está errada
  if (mFim !== null) {
    const regular = porMes(fichas, new Set(["NR0001", "A01"]));
    const depois = [...regular.keys()].filter((m) => m > mFim).sort((a, b) => a - b);
    if (depois.length) {
      const x = deK(depois[0]!);
      alertas.push({ codigo: "SERVICO_APOS_EXCLUSAO", descricao: `A ficha traz soldo regular depois da exclusão (a partir de ${mm(x.ano, x.mes)}): confira se o militar engajou ou foi reincluído (sem exclusão, não há férias proporcionais a indenizar) ou se a data da exclusão está certa.` });
    }
  }
  // verba já paga nas fichas (a de outro processo também aparece, para conferir duplicidade)
  const outra: Verba = verba === "adicional" ? "indenizacao" : "adicional";
  if (pagamentos.length) {
    alertas.push({ codigo: "JA_PAGO", descricao: `Há ${verba === "adicional" ? "adicional de férias" : "indenização de férias"} nas fichas (${pagamentos.map((p) => `${p.codigo} ${mm(p.ano, p.mes)} R$ ${reais(p.valor)}`).join("; ")}): confira se é destas férias (duplicidade) antes de pedir a DEA.` });
  }
  const daOutra = porMes(fichas, CODIGOS_VERBA[outra]);
  if (daOutra.size) {
    const lista = [...daOutra.entries()].sort((a, b) => a[0] - b[0]).map(([m, v]) => `${mm(deK(m).ano, deK(m).mes)} R$ ${reais(v)}`).join("; ");
    alertas.push({ codigo: "OUTRA_VERBA_PAGA", descricao: `As fichas trazem ${outra === "adicional" ? "adicional de férias" : "indenização de férias"} paga (${lista}): confira se o processo da outra verba ainda é devido.` });
  }
  if (competencia && competencia.ano >= +hoje.slice(0, 4)) alertas.push({ codigo: "NAO_E_DEA", descricao: `A exclusão (${mm(competencia.ano, competencia.mes)}) é do exercício corrente: o pagamento é em folha, não por DEA.` });
  if (inicio && fim && ((entrada.periodoInicio && entrada.periodoInicio !== inicio) || (entrada.periodoFim && entrada.periodoFim !== fim))) {
    alertas.push({ codigo: "DIVERGENCIA_PERIODO", descricao: `O período da dívida (Informações) não é ${br(inicio)} a ${br(fim)} (início do período aquisitivo à exclusão): salve o quadro para ajustar.` });
  }
  let prescricao: PlanoFeriasProporcionais["prescricao"] = null;
  if (fim) {
    const limite = `${+fim.slice(0, 4) + 5}${fim.slice(4)}`;
    const referencia = dataValida(entrada.dataRequerimento) ? entrada.dataRequerimento : hoje;
    prescricao = { limite, referencia };
    if (referencia > limite) {
      if (dados.prescricaoInterrompida) pendencias.push(`Pedido depois do limite da prescrição (${br(limite)}), com interrupção informada: confira o ato que interrompeu.`);
      else alertas.push({ codigo: "PRESCRITO", descricao: `O pedido (${br(referencia)}) é posterior ao limite da prescrição (${br(limite)}, 5 anos da exclusão): sugere-se indeferir.` });
    }
  }
  if (!dados.atoExclusao?.trim()) alertas.push({ codigo: "ATO_EXCLUSAO_AUSENTE", descricao: "Informe o BI da exclusão (licenciamento, inatividade…), nº e data." });

  const devidos = devido !== null && competencia ? [{ ...competencia, valor: devido }] : [];
  const recebidos = competencia && recebido > 0 ? [{ ...competencia, valor: recebido }] : [];
  const nomeVerba = verba === "adicional" ? "Adicional de férias proporcional" : "Indenização de férias";
  const proporcao = avos !== null ? `${avos}/12` : "";
  const notas: Record<string, string> = {};
  if (devido !== null && competencia && ref) {
    notas[`${competencia.ano}-${competencia.mes}`] = `${nomeVerba}: ${verba === "adicional" ? "1/3 × " : ""}${proporcao} × R$ ${reais(remuneracao!)} (remuneração de ${mm(ref.ano, ref.mes)}, último mês de efetivo serviço) = R$ ${reais(devido)}; recebido R$ ${reais(recebido)}; diferença R$ ${reais(diferenca!)}.`;
  }

  // textos do verso
  let explicacao: string | null = null;
  if (inicio && fim && meses !== null && ref) {
    const nMeses = avos ?? meses;
    const qtd = `${nMeses <= 12 ? EXTENSO[nMeses] : nMeses} ${nMeses === 1 ? "mês" : "meses"}`;
    const entrada_ = motivo === "licenciamento" ? `foi incorporado em ${dataCurta(inicio)}` : `iniciou o período aquisitivo em ${dataCurta(inicio)}`;
    const saida = motivo === "licenciamento" ? "licenciado" : motivo === "inatividade" ? "transferido para a inatividade"
      : motivo === "falecimento" ? "excluído do serviço ativo por falecimento" : motivo === "desincorporacao" ? "desincorporado" : "excluído do serviço ativo";
    const naoRecebeu = verba === "adicional" ? "sem receber o adicional de férias" : "sem gozar as férias";
    const quem = motivo === "falecimento" ? "Seus sucessores fazem jus" : "Faz jus";
    const direito = verba === "adicional"
      ? `Faz jus ao adicional de férias proporcional, de um terço da remuneração na proporção de ${proporcao}`
      : `Faz jus à indenização das férias não gozadas, na proporção de ${proporcao} da remuneração`;
    const amparo = motivo === "licenciamento" ? "art. 63-A da Lei nº 4.375/1964 e § 1º do art. 80 do Decreto nº 4.307/2002" : "§ 1º do art. 80 do Decreto nº 4.307/2002 e inciso II do art. 9º da MP nº 2.215-10/2001";
    explicacao = `O militar ${entrada_} e foi ${saida} em ${dataCurta(fim)}, com ${qtd} de efetivo serviço (fração igual ou superior a quinze dias contada como mês), ${naoRecebeu}. ${direito.replace(/^Faz jus/, quem)} (${amparo}), com base na remuneração de ${MESES_CURTOS[ref.mes - 1]}/${ref.ano}, último mês de efetivo serviço (DIEx nº 373-APG 8/APG Sub Ch/APG Ch, de 22 DEZ 24).`;
  }
  const direitoDoc = dados.atoDireito?.trim() || (motivo === "licenciamento" ? "DIEx nº 131-ASSE1/SSEF/SEF, de 13 ABR 21" : "");
  const averbacao = entrada.averbacao?.trim().slice(0, 100);
  const documentos = [dados.atoIncorporacao?.trim().slice(0, 100), dados.atoExclusao?.trim().slice(0, 100), direitoDoc.slice(0, 100), averbacao]
    .filter((x, i, l): x is string => !!x && l.indexOf(x) === i);

  return {
    verba, fracao, inicio, fim, contagem, meses, periodosIntegrais, competencia, mesReferencia: ref, categoria, categoriaSugerida, soldo,
    parcelas, remuneracao, devido, pagamentos, recebido, diferenca, prescricao, devidos, recebidos, notas, alertas, pendencias,
    textos: { explicacao, documentos },
  };
}

/** Limpa o que vem da tela (só os campos conhecidos, com a forma certa). */
export function limparDadosProporcionais(d: DadosFeriasProporcionais): DadosFeriasProporcionais {
  const data = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const texto = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const ids = new Set(PARCELAS.map((p) => p.id));
  const percentuais = Object.fromEntries(Object.entries(d.percentuais ?? {})
    .filter(([k_, v]) => ids.has(k_) && k_ !== "soldo" && typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 200)
    .map(([k_, v]) => [k_, Math.round(v * 100) / 100]));
  const vinculos = Object.fromEntries(Object.entries(d.vinculos ?? {})
    .filter(([k_, v]) => /^\d{4}-\d{1,2}-[A-Z0-9]+$/.test(k_) && typeof v === "boolean"));
  const meses = typeof d.meses === "number" && Number.isFinite(d.meses) && d.meses >= 0 && d.meses <= 12 ? Math.round(d.meses) : undefined;
  const integrais = typeof d.periodosIntegrais === "number" && Number.isFinite(d.periodosIntegrais) && d.periodosIntegrais > 0 ? Math.min(10, Math.floor(d.periodosIntegrais)) : undefined;
  return {
    inicioPeriodo: data(d.inicioPeriodo), dataExclusao: data(d.dataExclusao),
    motivo: motivoValido(d.motivo),
    exclusaoDisciplinar: d.exclusaoDisciplinar === true,
    categoria: categoriaSoldo(d.categoria)?.id ?? "",
    ...(meses !== undefined ? { meses } : {}),
    ...(integrais !== undefined ? { periodosIntegrais: integrais } : {}),
    atoIncorporacao: texto(d.atoIncorporacao, 100), atoExclusao: texto(d.atoExclusao, 100), atoDireito: texto(d.atoDireito, 100),
    ...(Object.keys(percentuais).length ? { percentuais } : {}),
    vinculos,
    prescricaoInterrompida: d.prescricaoInterrompida === true,
  };
}

/** Rubrica da verba (Receita): a que já houver, a posição 1 vazia ou a 1ª receita vazia (até a 6ª). */
export function rubricaDaVerba(rubricas: { posicao: number; codigo: string; tipo: string }[], codigo: string) {
  const lista = rubricas.map((r) => ({ ...r, codigo: r.codigo ?? "" }));
  const prefixo = codigo.slice(0, 4);
  const existente = lista.find((r) => r.codigo.trim().toUpperCase().startsWith(prefixo));
  if (existente) return { mudadas: existente.tipo === "Receita" ? [] : [{ ...existente, tipo: "Receita" }], posicao: existente.posicao };
  const vazia = lista.find((r) => r.posicao === 1 && !r.codigo.trim()) ?? lista.find((r) => r.posicao <= 6 && !r.codigo.trim());
  return vazia ? { mudadas: [{ ...vazia, codigo, tipo: "Receita" }], posicao: vazia.posicao } : { mudadas: [], posicao: null };
}
