/**
 * Análise do Adicional de Habilitação antes das Informações (pedido do usuário, 27/11/2026): a memória de cálculo que o
 * sistema entende como o pagamento correto, explicada ao operador. Vale só para os processos novos (complementos.analiseAdicHab).
 *
 * Roteiro (validado com o processo pago do Maj Couto e aplicado aos do Cb Kyldery, da 2º Ten Mulatinho e do 2º Sgt Quinebre):
 * 1. Percentual da Lei 13.954/2019 (Anexo III) vigente em cada dia, escalonado em 1º de julho de 2020 a 2023 (planoAdicHab).
 * 2. Posto e promoções sugeridos pelo soldo das fichas (NR0001/A01), quando o quadro não os informa.
 * 3. Natalino: diferença de dezembro × os meses do 13º efetivamente pago (13º ÷ remuneração de dezembro), não os meses com soldo.
 * 4. Período: se as fichas mostram o percentual antigo depois do fim pedido (até dezembro do ano anterior), sugere estender.
 * 5. Atrasados do adicional (AR0003/ER0003/A23): o cálculo automático não os conta como recebidos; aqui cada um é ligado ao
 *    mês a que se refere — o pagamento atrasado do percentual antigo (mês com recebido zerado) ou o retroativo da majoração
 *    (valor = n × diferença mensal: os n meses anteriores ao pagamento) — e vira recebido DIGITADO, com Fusex e Pensão Militar
 *    proporcionais (os descontos "AT" já cobrados na folha).
 * 6. Documentos que faltam para fechar a análise (fichas do período e do ano seguinte, ato do direito, requerimento).
 */
import { calcular } from "@painel-ea/engine";
import {
  CODIGOS_AH, ESPECIE_ADIC_HAB, planoAdicHab, percentualAH, RUBRICA_ADIC_HAB, RUBRICA_FERIAS, RUBRICA_FUSEX, RUBRICA_FUSEX_DEP, RUBRICA_NATAL,
  RUBRICA_PMIL, RUBRICA_PMIL_15, TABELA_AH, dependentesNoMes, fracaoFerias, pensaoNoAno, type Alerta, type DadosAdicHab, type PlanoAdicHab,
} from "./adic-hab";
import { montarEntrada } from "./calculo";
import type { FichaLida } from "./receitas";
import { categoriasComSoldo, categoriaSoldo } from "./soldos";

const CODIGOS_SOLDO = new Set(["NR0001", "A01"]);
const CODIGOS_ATRASADO = new Set(["AR0003", "ER0003", "FR0003", "A23"]);
/** Soldo pago em atraso (mês de licenciamento, convocação ou afastamento pago depois). */
const CODIGOS_SOLDO_ATRASADO = new Set(["AR0001", "ER0001", "FR0001"]);
/** Adicional de férias pago no mês (1/3) e o de férias raio-X (2/9; o atrasado AR0092 fica para a pendência do plano). */
const CODIGOS_FERIAS_FICHA = new Set(["NR0092", "AD2"]);
const CODIGOS_FERIAS_RX = new Set(["NR0091", "AR0091"]);
/** Descontos guardados à parte nas fichas (lib/receitas DESCONTOS_GUARDADOS). */
const CODIGOS_ESTORNO_AH = new Set(["G03", "DR0003"]);
const CODIGOS_PMIL = new Set(["Z02", "ZKC", "ND0002", "ND0039"]);
const CODIGOS_FUSEX = new Set(["Z01", "ND0001"]);
const CODIGOS_FUSEX_DEP = new Set(["ZM5", "ZM7", "ND0011"]);
/**
 * Base do Fusex e da Pensão Militar: soldo, adicional de habilitação, adicional militar, adicional de compensação por
 * disponibilidade e compensação orgânica (raio-X: A09/NR0009).
 */
const BASE_DESCONTOS = new Set(["NR0001", "A01", "NR0003", "A03", "NR0014", "A14", "NR0170", "AL0", "NR0009", "A09"]);
/** Parcelas do 13º: a 2ª (às vezes já o 13º inteiro) e a 1ª (adiantamento). */
const NATAL_2 = new Set(["NR0085", "A85"]);
const NATAL_1 = new Set(["NR0084", "A84"]);
/** Remuneração de dezembro que serve de base ao 13º: soldo, adicionais e gratificações mensais. */
const BASE_13 = new Set(["NR0001", "A01", "NR0003", "A03", "NR0014", "A14", "NR0170", "AL0", "A07", "A08", "NR0007", "NR0008", "NR0010", "A10", "NR0009", "A09"]);

export type ComAnalise = { especie_divida?: string | null; complementos?: unknown };
const marcador = (p: ComAnalise) => (p.complementos as { analiseAdicHab?: { pendente?: boolean; concluida?: string } } | null | undefined)?.analiseAdicHab;
/** Processo novo de Adicional de Habilitação criado com a análise (marcador gravado na criação, a partir de 27/11/2026). */
export const temAnaliseAdicHab = (p: ComAnalise) => p.especie_divida === ESPECIE_ADIC_HAB && !!marcador(p);
/** A análise ainda não foi concluída (o operador não clicou em Prosseguir). */
export const analiseAdicHabPendente = (p: ComAnalise) => temAnaliseAdicHab(p) && !marcador(p)!.concluida;

export interface EntradaAnaliseAdicHab {
  fichas: FichaLida[];
  /** Início do direito (conclusão do curso ou termo inicial) e fim do período pedido ("AAAA-MM-DD"). */
  inicio: string | null;
  fim: string | null;
  dados: DadosAdicHab;
  dataRequerimento?: string | null;
  averbacao?: string | null;
  hoje: string;
  /** false: mantém o período pedido (não estende até o último mês com o percentual antigo). */
  estender?: boolean;
  /** false: não apara os meses iniciais já pagos (na época ou por atrasado); o período começa no início do direito. */
  aparar?: boolean;
  /** Uso interno (2ª passada): o início do direito e os atrasados ligados a meses que ficaram antes do período aparado. */
  inicioDireito?: string;
  atrasadosAnteriores?: AtrasadoAnalisado[];
  pendenciasAnteriores?: string[];
}
export interface LinhaMemoria {
  ano: number; mes: number; soldo: number | null; percentual: number; dias: number; diasMes: number;
  devido: number; recebidoFicha: number; atrasado: number; diferenca: number;
  natal: number; ferias: number; fusex: number; pensao: number; pensao15: number; dependente: number; liquido: number;
}
export interface AtrasadoAnalisado {
  ano: number; mes: number; valor: number;
  tipo: "percentual-antigo" | "majoracao" | "estorno" | "fora-do-periodo" | "indefinido";
  meses: { ano: number; mes: number; valor: number }[];
  explicacao: string;
}
export interface NatalAnalisado { ano: number; diferenca: number; avos: number; avosMesesSoldo: number; pago13: number | null; base13: number | null; valor: number; explicacao: string }
export interface AnaliseAdicHab {
  pronta: boolean;
  /** Início do direito (pode diferir do início do período, quando os primeiros meses já foram pagos). */
  inicioDireito: string | null;
  inicio: string | null; fimPedido: string | null; fim: string | null; fimSugerido: string | null;
  /** Último mês (até dezembro do ano anterior) em que as fichas ainda pagam o percentual antigo depois do fim pedido. */
  fimPossivel: string | null;
  tipo: string | null; tipoNome: string | null; percentualRecebido: number | null;
  faixas: { de: string; ate: string; percentual: number; diferenca: number | null }[];
  postos: { desde: string; categoria: string; nome: string }[]; postosSugeridos: boolean;
  natalino: NatalAnalisado[];
  ferias: { ano: number; mes: number; valor: number }[];
  atrasados: AtrasadoAnalisado[];
  memoria: LinhaMemoria[];
  totais: { a03: number; natal: number; ferias: number; fusex: number; pensao: number; pensao15: number; dependente: number; liquido: number };
  /** O quadro do adicional com as sugestões (postos, avos), para gravar ao prosseguir. */
  dados: DadosAdicHab;
  /**
   * Lançamentos a gravar como DIGITADOS (o automático não os sobrescreve): o recebido A03 inteiro dos meses com atrasado ou
   * estorno; os descontos já cobrados sobre o atrasado (recebido Z01/Z02/ZM7) ou os devidos de novo pelo estorno (devido).
   */
  lancamentosDigitados: { tipo: "devido" | "recebido"; ano: number; mes: number; rubrica: string; valor: number }[];
  /** De onde vieram a Pensão Militar e o Fusex de dependentes (true: lidos nos descontos da ficha). */
  descontosDaFicha: { pensao: boolean; dependentes: boolean };
  /** Lançamentos que o cálculo automático gravará (origem pdf). */
  plano: PlanoAdicHab | null;
  /** Dados que faltam para a análise, cada um com o que é preciso e onde obter (carregar o PDF ou digitar). */
  faltas: string[];
  /** Leitura a conferir: fichas lidas por OCR (totais que não fecham) ou digitadas à mão. */
  conferir: string[];
  pendencias: string[]; alertas: Alerta[];
  textos: { explicacao: string | null; documentos: string[] };
  fichasAnos: number[];
}

const k = (ano: number, mes: number) => ano * 12 + mes;
const de = (m: number) => ({ ano: Math.floor((m - 1) / 12), mes: ((m - 1) % 12) + 1 });
const centavos = (v: number) => Math.round((v + Math.sign(v) * 1e-9) * 100) / 100;
const dd = (n: number) => String(n).padStart(2, "0");
const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const MESES = ["JAN", "FEV", "MAR", "ABR", "MAIO", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const mmm = (ano: number, mes: number) => `${MESES[mes - 1]}/${ano}`;
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const curta = (d: string) => `${+d.slice(8, 10) === 1 ? "1º" : d.slice(8, 10)} ${MESES[+d.slice(5, 7) - 1]} ${d.slice(2, 4)}`;
const ultimoDia = (ano: number, mes: number) => `${ano}-${dd(mes)}-${dd(diasNoMes(ano, mes))}`;
const reais = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function porMes(fichas: FichaLida[], codigos: Set<string>, descontos = false) {
  const m = new Map<number, number>();
  for (const f of fichas) for (const l of descontos ? f.descontos ?? [] : f.linhas) {
    if (!codigos.has(l.codigo.trim().toUpperCase())) continue;
    l.meses.forEach((v, i) => { if (v) m.set(k(f.ano, i + 1), centavos((m.get(k(f.ano, i + 1)) ?? 0) + v)); });
  }
  return m;
}

/**
 * Meses do 13º pagos no ano: o 13º (só a 2ª parcela, ou as duas) ÷ remuneração de dezembro × 12, quando dá um número inteiro
 * de meses. Se não fecha com dezembro, tenta a remuneração do mês em que a 2ª parcela foi paga (caso Márcio Barbosa: 13º pago
 * em novembro, com o adicional, e dezembro sem o adicional). `adicional` é o adicional de habilitação contido nessa remuneração.
 */
export function avosDo13(fichas: FichaLida[], ano: number): { avos: number; pago: number; base: number; mesBase: number; adicional: number } | null {
  const f = fichas.filter((x) => x.ano === ano);
  if (!f.length) return null;
  const soma = (codigos: Set<string>, mes?: number) => centavos(f.flatMap((x) => x.linhas).filter((l) => codigos.has(l.codigo.trim().toUpperCase()))
    .reduce((s, l) => s + (mes ? l.meses[mes - 1] ?? 0 : l.meses.reduce((a, b) => a + b, 0)), 0));
  const mesesNatal2 = [...new Set(f.flatMap((x) => x.linhas).filter((l) => NATAL_2.has(l.codigo.trim().toUpperCase()))
    .flatMap((l) => l.meses.map((v, i) => (v ? i + 1 : 0)).filter(Boolean)))].sort((a, b) => b - a);
  // SIAPPES: a A85 é o 13º inteiro (o adiantamento A84 é descontado depois); SIPPES: as duas parcelas (NR0084 + NR0085)
  const siappes = f.every((x) => x.sistema === "siappes");
  // no SIAPPES a A85 costuma ser o 13º inteiro, mas às vezes é só a 2ª parcela (sem o desconto do adiantamento: caso de raio-X
  // 2020, A84 + A85 = 12/12): entre as leituras que dão meses inteiros, fica a mais próxima dos meses com soldo no ano
  const mesesComSoldo = Array.from({ length: 12 }, (_, i) => soma(CODIGOS_SOLDO, i + 1)).filter((v) => v > 0).length || 12;
  for (const mesBase of [12, ...mesesNatal2.filter((m) => m !== 12)]) {
    const base = soma(BASE_13, mesBase);
    if (base <= 0) continue;
    const candidatos = (siappes ? [soma(NATAL_2), centavos(soma(NATAL_2) + soma(NATAL_1))] : [centavos(soma(NATAL_2) + soma(NATAL_1)), soma(NATAL_2)])
      .map((pago) => ({ pago, r: (pago / base) * 12 }))
      .filter(({ pago, r }) => pago > 0 && Math.abs(r - Math.round(r)) <= 0.05 && Math.round(r) >= 1 && Math.round(r) <= 12);
    const melhor = siappes ? [...candidatos].sort((a, b) => Math.abs(Math.round(a.r) - mesesComSoldo) - Math.abs(Math.round(b.r) - mesesComSoldo))[0] : candidatos[0];
    if (melhor) return { avos: Math.round(melhor.r), pago: melhor.pago, base, mesBase, adicional: soma(CODIGOS_AH, mesBase) };
  }
  return null;
}

/** Posto no início e promoções, pelo soldo das fichas (a categoria cujo soldo da tabela bate com o pago no mês). */
export function postosPelaFicha(fichas: FichaLida[], inicio: string, fim: string) {
  const soldos = porMes(fichas, CODIGOS_SOLDO);
  const ini = k(+inicio.slice(0, 4), +inicio.slice(5, 7)), fi = k(+fim.slice(0, 4), +fim.slice(5, 7));
  const postos: { desde: string; categoria: string }[] = [];
  for (let m = ini; m <= fi; m++) {
    const v = soldos.get(m);
    if (!v) continue;
    const { ano, mes } = de(m);
    const dia = m === ini ? inicio : `${ano}-${dd(mes)}-01`;
    const c = categoriasComSoldo(v, dia).at(-1);
    if (!c) continue;
    if (postos.at(-1)?.categoria !== c.id) postos.push({ desde: postos.length ? dia : inicio, categoria: c.id });
  }
  return postos;
}

const ONDE_LIDO = "no requerimento nem no BI lidos";
const INFORME = "Informe em “Dados do direito”, abaixo";
const COMO_FICHA = "Carregue o PDF da ficha (o escaneado é lido por OCR) ou digite os valores em “Digitar valores da ficha”, abaixo";

/** Trecho de meses do período num ano ("MAR a DEZ/2022", "JUL/2023"). */
function trecho(ano: number, m0: number, m1: number) {
  return m0 === m1 ? mmm(ano, m0) : `${MESES[m0 - 1]} a ${MESES[m1 - 1]}/${ano}`;
}

/** Fichas que faltam, ano a ano, e meses do período sem o soldo lido (ficha incompleta ou OCR que não reconheceu a linha). */
export function faltasDasFichas(fichas: FichaLida[], inicio: string, fim: string): string[] {
  const soldo = porMes(fichas, CODIGOS_SOLDO);
  const out: string[] = [];
  const a0 = +inicio.slice(0, 4), a1 = +fim.slice(0, 4);
  const semFicha: { ano: number; m0: number; m1: number }[] = [];
  for (let ano = a0; ano <= a1; ano++) {
    const m0 = ano === a0 ? +inicio.slice(5, 7) : 1, m1 = ano === a1 ? +fim.slice(5, 7) : 12;
    const f = fichas.find((x) => x.ano === ano);
    if (!f) { semFicha.push({ ano, m0, m1 }); continue; }
    const sem: number[] = [];
    for (let m = m0; m <= m1; m++) if (!soldo.get(k(ano, m))) sem.push(m);
    if (sem.length) out.push(`Soldo (NR0001/A01) de ${sem.length === m1 - m0 + 1 ? trecho(ano, m0, m1) : `${sem.map((m) => MESES[m - 1]).join(", ")}/${ano}`}: a ficha de ${ano}${f.origem === "ocr" ? " (lida por OCR)" : f.origem === "manual" ? " (digitada)" : ""} não traz esse valor${f.origem === "ocr" ? ", talvez o OCR não tenha reconhecido a linha" : ""}. Digite o soldo e o adicional pago desses meses em “Digitar valores da ficha”, abaixo.`);
  }
  if (semFicha.length) out.unshift(...semFicha.map(({ ano, m0, m1 }) => `Ficha financeira de ${ano} (meses do período: ${trecho(ano, m0, m1)}): soldo (NR0001/A01) e adicional de habilitação pago (NR0003/A03) de cada mês. ${COMO_FICHA}.`));
  return out;
}

/** Fichas lidas por OCR (com os totais que não fecham) e fichas digitadas: o que o operador deve conferir. */
export function conferenciaDasFichas(fichas: FichaLida[]): string[] {
  const out: string[] = [];
  for (const f of fichas) {
    const de = `Ficha de ${f.ano} lida por OCR${f.arquivo ? ` (${f.arquivo})` : ""}`;
    if (f.origem === "ocr" && f.editada) out.push(`${de} e corrigida à mão: confira os valores da memória com a ficha.`);
    else if (f.origem === "ocr") {
      const c = f.conferencia ?? { linhas: [], meses: [] };
      const presentes = new Set(f.linhas.map((l) => l.codigo));
      const incompletas = (c.incompletas ?? []).filter((x) => !presentes.has(x));
      const erros = [
        incompletas.length ? (incompletas.length > 1 ? `as linhas ${incompletas.join(", ")} não foram reconhecidas inteiras e ficaram de fora` : `a linha ${incompletas[0]} não foi reconhecida inteira e ficou de fora`) : "",
        c.linhas.length ? `a soma dos meses não bate com o total impresso ${c.linhas.length > 1 ? `nas linhas ${c.linhas.join(", ")}` : `na linha ${c.linhas[0]}`}` : "",
        c.meses.length ? `receitas menos descontos não fecham com o líquido em ${c.meses.map((m) => MESES[m - 1]).join(", ")}` : "",
        c.semTotais ? "a linha dos totais líquidos não foi lida, então os meses não puderam ser conferidos: compare todas as linhas com a ficha" : "",
      ].filter(Boolean);
      out.push(erros.length
        ? `${de}: ${erros.join("; ")}. Algum número foi mal reconhecido: compare com a ficha e corrija em “Digitar valores da ficha” (os meses a conferir ficam destacados).`
        : `${de}: os totais impressos conferem com os meses; mesmo assim, compare o soldo e o adicional da memória com a ficha.`);
    } else if (f.origem === "manual") out.push(`Ficha de ${f.ano} digitada à mão: anexe a ficha ao processo (mesmo escaneada) para a conferência do CPEx.`);
    else if (f.editada) out.push(`Ficha de ${f.ano}: valores alterados à mão sobre a ficha lida.`);
  }
  return out;
}

/** Linhas essenciais (soldo e adicional) que o OCR não reconheceu inteiras: sem elas, a análise tomaria o recebido por zero. */
export function faltasDaLeituraOcr(fichas: FichaLida[]): string[] {
  const nomes: Record<string, string> = { NR0001: "soldo", A01: "soldo", NR0003: "adicional de habilitação pago", A03: "adicional de habilitação pago",
    AR0003: "adicional atrasado", A23: "adicional atrasado" };
  return fichas.filter((f) => f.origem === "ocr").flatMap((f) => {
    const presentes = new Set(f.linhas.map((l) => l.codigo));
    const essenciais = (f.conferencia?.incompletas ?? []).filter((x) => nomes[x] && !presentes.has(x));
    const out = essenciais.length ? [`Ficha de ${f.ano} (lida por OCR): ${essenciais.map((x) => `a linha ${x} (${nomes[x]})`).join(" e ")} não foi reconhecida inteira. Digite os 12 meses em “Digitar valores da ficha”, abaixo; sem isso, a análise toma o valor como não pago.`] : [];
    // a linha inteira (com o código) pode ter se perdido: com soldo e sem nenhum adicional, pergunta
    const temSoldo = f.linhas.some((l) => CODIGOS_SOLDO.has(l.codigo) && l.meses.some((v) => v));
    if (temSoldo && !f.editada && !f.linhas.some((l) => CODIGOS_AH.has(l.codigo)) && !essenciais.some((x) => /0003$|^A03$/.test(x)))
      out.push(`Ficha de ${f.ano} (lida por OCR): a linha do adicional de habilitação pago (NR0003/A03) não foi encontrada. Se o militar recebia o adicional nesse ano, digite os valores em “Digitar valores da ficha”, abaixo; sem isso, a análise toma o adicional como não pago.`);
    return out;
  });
}

export function analisarAdicHab(e: EntradaAnaliseAdicHab): AnaliseAdicHab {
  const { fichas, hoje } = e;
  const faltas: string[] = [], pendencias: string[] = [], alertas: Alerta[] = [], conferir: string[] = [];
  const fichasAnos = [...new Set(fichas.map((f) => f.ano))].sort();
  const vazio: AnaliseAdicHab = { conferir,
    pronta: false, inicioDireito: e.inicioDireito ?? e.inicio, inicio: e.inicio, fimPedido: e.fim, fim: e.fim, fimSugerido: null, fimPossivel: null, tipo: null, tipoNome: null, percentualRecebido: null,
    faixas: [], postos: [], postosSugeridos: false, natalino: [], ferias: [], atrasados: [], memoria: [],
    totais: { a03: 0, natal: 0, ferias: 0, fusex: 0, pensao: 0, pensao15: 0, dependente: 0, liquido: 0 },
    dados: e.dados, lancamentosDigitados: [], descontosDaFicha: { pensao: false, dependentes: false }, plano: null, faltas, pendencias, alertas, textos: { explicacao: null, documentos: [] }, fichasAnos,
  };
  const tipo = e.dados.tipo && TABELA_AH[e.dados.tipo] ? e.dados.tipo : null;
  if (!e.inicio) faltas.push(`Início do direito (data de conclusão do curso ou termo inicial do reconhecimento): não encontrado ${ONDE_LIDO}. ${INFORME}.`);
  if (!tipo) faltas.push(`Tipo do curso (formação, especialização, aperfeiçoamento ou altos estudos): ${e.dados.percentualPedido ? `o percentual pedido (${String(e.dados.percentualPedido).replace(".", ",")}%) não indica o tipo` : `não identificado ${ONDE_LIDO}`}. ${INFORME}.`);
  conferir.push(...conferenciaDasFichas(fichas));
  faltas.push(...faltasDaLeituraOcr(fichas));
  if (!e.inicio || !tipo || !fichas.length) {
    if (!fichas.length) faltas.push(...(e.inicio ? faltasDasFichas(fichas, e.inicio, e.fim && e.fim >= e.inicio ? e.fim : ultimoDia(+e.inicio.slice(0, 4), 12))
      : [`Fichas financeiras do período (SIPPES ou SIAPPES): soldo (NR0001/A01) e adicional de habilitação pago (NR0003/A03) de cada mês. ${COMO_FICHA}.`]));
    return vazio;
  }
  const inicio = e.inicio;
  // prescrição quinquenal: só as parcelas dos 5 anos anteriores ao requerimento (ex.: pedido desde 24/06/2019,
  // requerimento de 22/10/2025 → a partir de 22/10/2020, como a Informação da OM)
  const limitePrescricao = e.dataRequerimento && /^\d{4}-\d{2}-\d{2}$/.test(e.dataRequerimento) ? `${+e.dataRequerimento.slice(0, 4) - 5}${e.dataRequerimento.slice(4, 10)}` : null;
  if (limitePrescricao && inicio < limitePrescricao && (!e.fim || e.fim >= limitePrescricao)) return analisarAdicHab({ ...e, inicio: limitePrescricao, inicioDireito: e.inicioDireito ?? inicio,
    pendenciasAnteriores: [...(e.pendenciasAnteriores ?? []), `Prescrição: o requerimento é de ${br(e.dataRequerimento!)}, então as parcelas anteriores a ${br(limitePrescricao)} estão prescritas. O período começa nesse dia (o direito vem de ${br(inicio)}).`] });
  const anoFechado = +hoje.slice(0, 4) - 1;
  let fimPedido = e.fim && e.fim >= inicio ? e.fim : ultimoDia(+inicio.slice(0, 4), 12);
  if (+fimPedido.slice(0, 4) > anoFechado) fimPedido = ultimoDia(anoFechado, 12) < inicio ? fimPedido : ultimoDia(anoFechado, 12);

  // posto e promoções pelo soldo da ficha (quando o quadro não traz)
  const ahFicha = porMes(fichas, CODIGOS_AH), soldoFicha = porMes(fichas, CODIGOS_SOLDO);
  /** Diferença do mês pela ficha e pela lei (soldo pago × percentual da lei − adicional pago). */
  const difLei = (m: number) => { const s = soldoFicha.get(m); return s ? centavos((s * percentualAH(tipo, ultimoDia(de(m).ano, de(m).mes))) / 100 - (ahFicha.get(m) ?? 0)) : 0; };
  /**
   * Meses que um retroativo pago em `p` cobre: as diferenças dos meses imediatamente anteriores, somadas para trás, batem com o
   * valor (ex.: AR0003 de 28.065,51 em NOV/2025 = 3 × 2.720,85 + 7 × 2.843,28, de JAN a OUT/2025, com o reajuste).
   */
  const mesesDoRetroativo = (p: number, valor: number, dif: (m: number) => number, minimo: number) => {
    let soma = 0;
    const meses: number[] = [];
    for (let m = p - 1; m >= minimo; m--) {
      const d = dif(m);
      if (d <= 0.005) break;
      soma = centavos(soma + d);
      meses.push(m);
      if (Math.abs(soma - valor) <= 0.02 + 0.005 * meses.length) return meses;
      if (soma > valor + 1) return null;
    }
    return null;
  };
  // meses depois do fim pedido pagos por um retroativo posterior continuam na extensão (o reflexo nas férias e no 13º desses
  // meses pode faltar, como no caso Mulatinho); o retroativo é abatido mês a mês mais abaixo
  const fiPedido = k(+fimPedido.slice(0, 4), +fimPedido.slice(5, 7));
  // fim sugerido: meses seguidos depois do fim pedido em que a ficha ainda paga menos que a lei (até dezembro do ano anterior)
  let fimSugerido: string | null = null;
  let fimPossivel: string | null = null;
  for (let m = fiPedido + 1; m <= k(anoFechado, 12); m++) {
    const { ano, mes } = de(m), s = soldoFicha.get(m), pago = ahFicha.get(m) ?? 0;
    if (!s || !fichas.some((f) => f.ano === ano)) break;
    if (pago >= centavos((s * percentualAH(tipo, ultimoDia(ano, mes))) / 100) - 0.01) break;
    fimPossivel = ultimoDia(ano, mes);
  }
  if (e.estender !== false) fimSugerido = fimPossivel;
  let fim = fimSugerido ?? fimPedido;
  // fim do serviço (licenciamento, exclusão): se as fichas mostram o soldo parar antes do fim, a dívida para ali. Sem isso, os
  // meses sem serviço seriam devidos pelo soldo da tabela. No último mês só com soldo atrasado, os dias vêm da proporção paga.
  const soldoAtrasado = porMes(fichas, CODIGOS_SOLDO_ATRASADO);
  let fimServico: string | null = null;
  const fimAntesDoServico = fim;
  {
    const ini1 = k(+inicio.slice(0, 4), +inicio.slice(5, 7)), fi1 = k(+fim.slice(0, 4), +fim.slice(5, 7));
    let ultimo = 0;
    for (let m = fi1; m >= ini1; m--) if (soldoFicha.get(m) || soldoAtrasado.get(m)) { ultimo = m; break; }
    const temFichas = (de1: number, ate: number) => { for (let m = de1; m <= ate; m++) if (!fichas.some((f) => f.ano === de(m).ano)) return false; return true; };
    if (ultimo && ultimo < fi1 && temFichas(ultimo + 1, fi1)) {
      const { ano, mes } = de(ultimo);
      let dia = diasNoMes(ano, mes);
      if (!soldoFicha.get(ultimo)) {
        const anterior = [...Array(12).keys()].map((i) => soldoFicha.get(ultimo - 1 - i)).find(Boolean);
        if (anterior) dia = Math.min(dia, Math.max(1, Math.round((soldoAtrasado.get(ultimo)! / anterior) * 30)));
      }
      fimServico = `${ano}-${dd(mes)}-${dd(dia)}`;
      if (fimServico < fim && fimServico >= inicio) { fim = fimServico; if (fimSugerido) fimSugerido = fim; } else fimServico = null;
    }
  }
  const postosInformados = (e.dados.postos ?? []).filter((p) => categoriaSoldo(p.categoria) && /^\d{4}-\d{2}-\d{2}$/.test(p.desde));
  const postosFicha = postosInformados.length ? [] : postosPelaFicha(fichas, inicio, fim);
  // o acerto da promoção (soldo e adicional atrasados na mesma fração do aumento) dá o dia exato: FR0001 de 1/30 em SET = 31/AGO
  if (postosFicha.length > 1) {
    const atrasadoAH = porMes(fichas, CODIGOS_ATRASADO);
    for (const pt of postosFicha.slice(1)) {
      const p = k(+pt.desde.slice(0, 4), +pt.desde.slice(5, 7));
      if (pt.desde.slice(8) !== "01") continue;
      const sAtr = soldoAtrasado.get(p), vAh = atrasadoAH.get(p), sP = soldoFicha.get(p), sM = soldoFicha.get(p - 1), aP = ahFicha.get(p), aM = ahFicha.get(p - 1);
      if (!sAtr || !sP || !sM || sP <= sM) continue;
      const fr = sAtr / (sP - sM);
      if (fr <= 0 || fr >= 1) continue;
      if (vAh && aP && aM && aP > aM && Math.abs(vAh / (aP - aM) - fr) > 0.01) continue;
      const { ano: a1, mes: m1 } = de(p - 1), dias = Math.round(fr * 30);
      if (dias >= 1 && dias < diasNoMes(a1, m1)) pt.desde = `${a1}-${dd(m1)}-${dd(diasNoMes(a1, m1) - dias + 1)}`;
    }
  }
  const postos = postosInformados.length ? postosInformados : postosFicha;

  // meses do 13º pelo que foi pago (quando diferem dos meses com soldo)
  const avosNatal: Record<string, number> = { ...(e.dados.avosNatal ?? {}) };
  const do13: Record<number, ReturnType<typeof avosDo13>> = {};
  for (let ano = +inicio.slice(0, 4); ano <= +fim.slice(0, 4); ano++) {
    const d = (do13[ano] = avosDo13(fichas, ano));
    if (avosNatal[String(ano)] !== undefined || !d) continue;
    // o 13º já foi pago sobre uma remuneração com o adicional devido (o da lei): não há diferença de natalino
    const soldoBase = soldoFicha.get(k(ano, d.mesBase)) ?? 0;
    const jaPago = d.mesBase !== 12 && soldoBase > 0 && d.adicional >= centavos((soldoBase * percentualAH(tipo, ultimoDia(ano, 12))) / 100) - 0.01;
    avosNatal[String(ano)] = jaPago ? 0 : d.avos;
  }
  // Pensão Militar e Fusex de dependentes pelos descontos da ficha (quando guardados), no 1º mês do período que os tenha
  const ini0 = k(+inicio.slice(0, 4), +inicio.slice(5, 7)), fi0 = k(+fim.slice(0, 4), +fim.slice(5, 7));
  const base = porMes(fichas, BASE_DESCONTOS), pmil = porMes(fichas, CODIGOS_PMIL, true), dep = porMes(fichas, CODIGOS_FUSEX_DEP, true);
  // o percentual mais frequente nos meses (um mês incompleto ou com acerto não decide)
  const pctNoPeriodo = (mapa: Map<number, number>) => {
    const conta = new Map<number, number>();
    for (let m = ini0; m <= fi0 + 12; m++) if (mapa.get(m) && base.get(m)) {
      const p = Math.round((mapa.get(m)! / base.get(m)!) * 1000) / 10;
      conta.set(p, (conta.get(p) ?? 0) + 1);
    }
    return [...conta].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  // Pensão Militar POR ANO (a alíquota muda: 9,5% em 2020, 10,5% a partir de 2021), lida nos meses de cada ano
  let pensao15 = e.dados.pensao15, fusexDependentes = e.dados.fusexDependentes;
  let pensaoDaFicha = false, dependentesDaFicha = false;
  const pensaoPorAno: Record<string, number> = { ...(e.dados.pensaoPorAno ?? {}) };
  if (e.dados.pensao === undefined && !e.dados.pensaoPorAno) {
    for (let ano = +inicio.slice(0, 4); ano <= +fim.slice(0, 4); ano++) {
      const conta = new Map<number, number>();
      for (let m = k(ano, 1); m <= k(ano, 12); m++) if (pmil.get(m) && base.get(m)) {
        const p = Math.round((pmil.get(m)! / base.get(m)!) * 1000) / 10;
        conta.set(p, (conta.get(p) ?? 0) + 1);
      }
      const pAno = [...conta].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (pAno === undefined) continue;
      const op = [7.5, 9.5, 10.5].flatMap((p) => [{ p, mais: false, t: p }, { p, mais: true, t: p + 1.5 }]).find((o) => Math.abs(o.t - pAno) <= 0.1);
      if (!op) continue;
      pensaoPorAno[String(ano)] = op.p;
      if (op.mais) pensao15 = true;
      pensaoDaFicha = true;
    }
  }
  // Fusex de dependentes: o percentual e os meses em que a ficha mostra o desconto (o roteiro: só nesses meses)
  let mesesDependentes = e.dados.mesesDependentes;
  const pDep = pctNoPeriodo(dep);
  if (!fusexDependentes && pDep !== null) {
    const op = ([0.4, 0.5] as const).find((p) => Math.abs(p - pDep) <= 0.06);
    if (op) {
      fusexDependentes = op; dependentesDaFicha = true;
      mesesDependentes = [...dep.keys()].filter((m) => m >= ini0 && m <= fi0 && dep.get(m)! > 0).sort((a, b) => a - b).map((m) => `${de(m).ano}-${de(m).mes}`);
    }
  }
  // adicional de férias já pago com o adicional de habilitação devido (1/3 da remuneração com ele): sem diferença naquele mês
  let mesesFerias = e.dados.mesesFerias, feriasSemReflexo: number[] = [];
  if (!mesesFerias?.length && e.dados.ferias !== false) {
    const feriasFicha = porMes(fichas, new Set([...CODIGOS_FERIAS_FICHA, ...CODIGOS_FERIAS_RX])), remun = porMes(fichas, BASE_13);
    const naFicha = [...feriasFicha.keys()].filter((m) => m >= ini0 && m <= fi0).sort((a, b) => a - b);
    feriasSemReflexo = naFicha.filter((m) => {
      const s = soldoFicha.get(m), pago = ahFicha.get(m) ?? 0, r = remun.get(m);
      if (!s || !r) return false;
      const devidoCheio = centavos((s * percentualAH(tipo, ultimoDia(de(m).ano, de(m).mes))) / 100);
      const frac = fracaoFerias(fichas, de(m).ano, de(m).mes);
      return pago < devidoCheio - 0.01 && Math.abs(feriasFicha.get(m)! / frac - (r - pago + devidoCheio)) <= 1.5;
    });
    if (feriasSemReflexo.length) mesesFerias = naFicha.filter((m) => !feriasSemReflexo.includes(m)).map((m) => `${de(m).ano}-${de(m).mes}`);
  }
  const dados: DadosAdicHab = { ...e.dados, postos, avosNatal,
    ...(Object.keys(pensaoPorAno).length ? { pensaoPorAno } : {}), ...(pensao15 ? { pensao15 } : {}),
    ...(fusexDependentes ? { fusexDependentes } : {}), ...(mesesDependentes ? { mesesDependentes } : {}),
    ...(feriasSemReflexo.length ? (mesesFerias!.length ? { mesesFerias } : { ferias: false }) : {}) };
  const plano = planoAdicHab({ fichas, inicio, fim, dados, dataRequerimento: e.dataRequerimento, averbacao: e.averbacao, hoje });
  const porChave = new Map(plano.meses.map((m) => [k(m.ano, m.mes), m]));
  const ini = k(+inicio.slice(0, 4), +inicio.slice(5, 7)), fi = k(+fim.slice(0, 4), +fim.slice(5, 7));
  /** Alíquotas do mês: a Pensão Militar do ano e a cota de dependentes só nos meses com o desconto. */
  const pensaoDoMes = (m: number) => pensaoNoAno(dados, de(m).ano);
  const depDoMes = (m: number) => dependentesNoMes(dados, de(m).ano, de(m).mes);

  // atrasados do adicional: ligados ao mês a que se referem
  const alocado = new Map<number, number>();
  const atrasados: AtrasadoAnalisado[] = [];
  /** O último mês antes de `p` com valor no mapa. */
  const ultimoAntes = (mapa: Map<number, number>, p: number) => { for (let m = p - 1; m >= p - 13; m--) if (mapa.get(m)) return { m, v: mapa.get(m)! }; return null; };
  let inicioPelaFolha: { data: string; valor: number; ano: number; mes: number } | null = null;
  for (const [p, valor] of [...porMes(fichas, CODIGOS_ATRASADO)].filter(([p]) => p > ini && p <= fi + 12).sort((a, b) => a[0] - b[0])) {
    const { ano, mes } = de(p);
    const antes = [...porChave.values()].filter((m) => k(m.ano, m.mes) < p).sort((a, b) => k(b.ano, b.mes) - k(a.ano, a.mes));
    // dias do próprio mês pagos em atraso (licenciamento/afastamento): sem soldo normal no mês e com o soldo atrasado na mesma
    // proporção (caso Márcio Barbosa: AR0003 de 281,77 e AR0001 de 2.348,10 em JUN/2025 = 9/30 do mês, até o licenciamento)
    const ahAnt = ultimoAntes(ahFicha, p), soldoAnt = ultimoAntes(soldoFicha, p), sAtr = soldoAtrasado.get(p) ?? 0;
    if (!soldoFicha.get(p) && sAtr && ahAnt && soldoAnt && Math.abs(valor / ahAnt.v - sAtr / soldoAnt.v) <= 0.01) {
      const dias = Math.round((valor / ahAnt.v) * 30), noPeriodo = porChave.get(p);
      if (noPeriodo) alocado.set(p, centavos((alocado.get(p) ?? 0) + valor));
      atrasados.push({ ano, mes, valor, tipo: noPeriodo ? "percentual-antigo" : "fora-do-periodo", meses: noPeriodo ? [{ ano, mes, valor }] : [],
        explicacao: `R$ ${reais(valor)} ≈ ${dias}/30 do adicional (R$ ${reais(ahAnt.v)}), pago junto com o soldo atrasado dos mesmos dias (R$ ${reais(sAtr)}): são dias do próprio mês de ${mmm(ano, mes)}${noPeriodo ? "" : ", fora do período"}, não de um mês anterior.` });
      continue;
    }
    // acerto da promoção: o soldo sobe no mês e o atrasado do adicional tem a mesma fração do aumento que o soldo atrasado
    // (ex.: FR0001 25,17 = 1/30 de 755,00 e FR0003 3,02 = 1/30 de 90,60, promoção a 1º Ten em 31/08/2021)
    const sP = soldoFicha.get(p), sM = soldoFicha.get(p - 1), aP = ahFicha.get(p), aM = ahFicha.get(p - 1);
    if (sAtr && sP && sM && aP && aM && sP > sM && aP > aM && Math.abs(valor / (aP - aM) - sAtr / (sP - sM)) <= 0.01) {
      const dias = Math.round((valor / (aP - aM)) * 30), alvoMes = porChave.get(p - 1);
      if (alvoMes) alocado.set(p - 1, centavos((alocado.get(p - 1) ?? 0) + valor));
      atrasados.push({ ano, mes, valor, tipo: alvoMes ? "percentual-antigo" : "fora-do-periodo", meses: alvoMes ? [{ ano: alvoMes.ano, mes: alvoMes.mes, valor }] : [],
        explicacao: `R$ ${reais(valor)} = ${dias}/30 do aumento do adicional na promoção (R$ ${reais(aM)} → R$ ${reais(aP)}), pago junto com o acerto do soldo (R$ ${reais(sAtr)}): ${dias} ${dias > 1 ? "dias" : "dia"} de ${mmm(de(p - 1).ano, de(p - 1).mes)} no novo posto.` });
      continue;
    }
    // diferença mensal de referência: a do mês anterior ao pagamento (no período, a do cálculo; fora dele, pela ficha e pela lei)
    const anterior = porChave.get(p - 1);
    const fichaAnterior = soldoFicha.get(p - 1) ? centavos((soldoFicha.get(p - 1)! * percentualAH(tipo, ultimoDia(de(p - 1).ano, de(p - 1).mes))) / 100 - (ahFicha.get(p - 1) ?? 0)) : 0;
    const cheio = anterior && anterior.dias === anterior.diasMes && (anterior.diferenca ?? 0) > 0 ? anterior
      : fichaAnterior > 0 ? { diferenca: fichaAnterior } : antes.find((m) => m.dias === m.diasMes && (m.diferenca ?? 0) > 0);
    const n = cheio ? valor / cheio.diferenca! : 0;
    // retroativo da majoração: n × a diferença mensal, pagando os n meses imediatamente anteriores ao pagamento
    if (cheio && Math.round(n) >= 1 && Math.abs(n - Math.round(n)) <= 0.02) {
      const alvo: { ano: number; mes: number; valor: number }[] = [];
      for (let m = p - 1, i = 0; i < Math.round(n) && m >= ini; m--, i++) {
        const x = porChave.get(m);
        if (x && (x.diferenca ?? 0) > 0) alvo.push({ ano: x.ano, mes: x.mes, valor: centavos(x.diferenca! - (alocado.get(m) ?? 0)) });
      }
      for (const a of alvo) alocado.set(k(a.ano, a.mes), centavos((alocado.get(k(a.ano, a.mes)) ?? 0) + a.valor));
      const fora = Math.round(n) - alvo.length;
      atrasados.push({ ano, mes, valor, tipo: alvo.length ? "majoracao" : "fora-do-periodo", meses: alvo.reverse(),
        explicacao: `R$ ${reais(valor)} = ${Math.round(n)} × R$ ${reais(cheio.diferenca!)} (a diferença mensal): retroativo da majoração de ${Math.round(n)} ${Math.round(n) > 1 ? "meses" : "mês"}, ligado ${alvo.length ? `aos meses imediatamente anteriores ao pagamento (${alvo.map((a) => mmm(a.ano, a.mes)).join(", ")})` : "a meses fora do período"}${fora > 0 && alvo.length ? `; ${fora} fora do período` : ""}. Confira no demonstrativo do pagamento se os meses são esses.` });
      continue;
    }
    // pagamento atrasado do percentual antigo: o mês anterior com o adicional zerado na ficha
    const vizinho = [p - 1, p, p + 1].map((m) => ahFicha.get(m) ?? 0).find((v) => v > 0) ?? 0;
    const zerado = antes.find((m) => m.recebido === 0 && (alocado.get(k(m.ano, m.mes)) ?? 0) === 0);
    if (vizinho > 0 && valor <= vizinho * 1.02 && zerado) {
      const diasPagos = Math.min(zerado.diasMes, Math.round((valor / vizinho) * zerado.diasMes));
      const v = centavos(Math.min(valor, (vizinho * Math.min(diasPagos, zerado.dias)) / zerado.diasMes));
      alocado.set(k(zerado.ano, zerado.mes), v);
      atrasados.push({ ano, mes, valor, tipo: "percentual-antigo", meses: [{ ano: zerado.ano, mes: zerado.mes, valor: v }],
        explicacao: `R$ ${reais(valor)} = ${diasPagos}/${zerado.diasMes} dias do adicional antigo (R$ ${reais(vizinho)}): é o pagamento atrasado de ${mmm(zerado.ano, zerado.mes)}, que na ficha está zerado.${v < valor ? ` Entra como recebido só a parte do período (${zerado.dias} dias: R$ ${reais(v)}).` : ""}` });
      continue;
    }
    // pagamento atrasado do percentual antigo de VÁRIOS meses zerados seguidos (caso Márcio Barbosa: AR0003 de 2.370,06 em
    // SET/2024 = 21 dias de JUN + JUL + AGO a 12%), preenchido do mês mais recente para trás; se o valor acaba no meio do
    // 1º mês do período, os dias pagos mostram o dia em que o direito começou na folha
    const refViz = ultimoAntes(ahFicha, p + 2);
    const pctAntigo = refViz && soldoFicha.get(refViz.m) ? refViz.v / soldoFicha.get(refViz.m)! : 0;
    const zerados: (typeof plano.meses)[number][] = [];
    for (const m of antes) {
      if (m.recebido !== 0 || (alocado.get(k(m.ano, m.mes)) ?? 0) !== 0) { if (zerados.length) break; continue; }
      if (zerados.length && k(zerados.at(-1)!.ano, zerados.at(-1)!.mes) !== k(m.ano, m.mes) + 1) break;
      zerados.push(m);
    }
    if (pctAntigo > 0 && zerados.length > 1 && valor > (refViz?.v ?? 0) * 1.02) {
      let resto = valor;
      const alvo: { ano: number; mes: number; valor: number }[] = [];
      for (const m of zerados) {
        if (resto < 0.01) break;
        const cheio = (m.soldo ?? soldoFicha.get(k(m.ano, m.mes)) ?? 0) * pctAntigo;
        const v = centavos(Math.min(resto, (cheio * m.dias) / m.diasMes));
        if (v <= 0) break;
        alvo.push({ ano: m.ano, mes: m.mes, valor: v });
        resto = centavos(resto - v);
      }
      if (resto <= 0.05 && alvo.length > 1) {
        for (const a of alvo) alocado.set(k(a.ano, a.mes), centavos((alocado.get(k(a.ano, a.mes)) ?? 0) + a.valor));
        const primeiro = alvo.at(-1)!, mPrim = porChave.get(k(primeiro.ano, primeiro.mes))!;
        const cheioPrim = ((mPrim.soldo ?? 0) * pctAntigo) / mPrim.diasMes;
        const diasPagos = cheioPrim ? Math.round(primeiro.valor / cheioPrim) : mPrim.dias;
        if (k(primeiro.ano, primeiro.mes) === ini && diasPagos < mPrim.dias) {
          const data = `${primeiro.ano}-${dd(primeiro.mes)}-${dd(mPrim.diasMes - diasPagos + 1)}`;
          if (data > inicio) inicioPelaFolha = { data, valor, ano, mes };
        }
        atrasados.push({ ano, mes, valor, tipo: "percentual-antigo", meses: alvo.reverse(),
          explicacao: `R$ ${reais(valor)} = adicional de ${String(Math.round(pctAntigo * 1000) / 10).replace(".", ",")}% de ${alvo.map((a) => mmm(a.ano, a.mes)).join(", ")} (${diasPagos} dias de ${MESES[primeiro.mes - 1]}): pagamento atrasado desses meses, que na ficha estão zerados.` });
        continue;
      }
    }
    // retroativo da majoração com diferenças mensais diferentes (reajuste ou promoção no meio): a soma para trás bate com o valor
    const cobre = mesesDoRetroativo(p, valor, (m) => porChave.has(m) ? centavos((porChave.get(m)!.diferenca ?? 0) - (alocado.get(m) ?? 0)) : difLei(m), Math.min(ini, p - 1) - 24);
    if (cobre && cobre.length > 1) {
      const alvo = cobre.filter((m) => porChave.has(m)).map((m) => ({ ...de(m), valor: centavos((porChave.get(m)!.diferenca ?? 0) - (alocado.get(m) ?? 0)) }));
      for (const a of alvo) alocado.set(k(a.ano, a.mes), centavos((alocado.get(k(a.ano, a.mes)) ?? 0) + a.valor));
      const ultimo = de(cobre[0]!), primeiro = de(cobre.at(-1)!);
      atrasados.push({ ano, mes, valor, tipo: alvo.length ? "majoracao" : "fora-do-periodo", meses: alvo.reverse(),
        explicacao: `R$ ${reais(valor)} = a soma das diferenças de ${mmm(primeiro.ano, primeiro.mes)} a ${mmm(ultimo.ano, ultimo.mes)} (${cobre.length} meses, com valores diferentes): retroativo da majoração desses meses${alvo.length ? "" : ", fora do período"}. Confira no demonstrativo do pagamento.` });
      continue;
    }
    if (p > fi && !antes.length) continue;
    atrasados.push({ ano, mes, valor, tipo: "indefinido", meses: [],
      explicacao: `R$ ${reais(valor)} não corresponde a meses inteiros da diferença nem ao adicional antigo de um mês: confira no demonstrativo a que meses se refere e lance o recebido em "Lançar valor recebido".` });
    faltas.push(`Demonstrativo do adicional atrasado de R$ ${reais(valor)} pago em ${mmm(ano, mes)}: a que meses ele se refere (o valor não bate com meses inteiros da diferença). Carregue o demonstrativo, ou lance esse recebido em “Lançar valor recebido” depois de prosseguir.`);
  }

  // adicional pago e descontado depois (G03/DR0003): o mês volta a ficar sem pagamento
  for (const [p, valor] of [...porMes(fichas, CODIGOS_ESTORNO_AH, true)].filter(([p]) => p > ini && p <= fi + 12).sort((a, b) => a[0] - b[0])) {
    const { ano, mes } = de(p);
    const alvo = [p - 1, p - 2, p - 3].find((m) => m >= ini && porChave.has(m) && Math.abs((ahFicha.get(m) ?? 0) - valor) <= Math.max(0.05, valor * 0.01));
    if (alvo) {
      alocado.set(alvo, centavos((alocado.get(alvo) ?? 0) - valor));
      atrasados.push({ ano, mes, valor, tipo: "estorno", meses: [{ ...de(alvo), valor: -valor }],
        explicacao: `Desconto do adicional de R$ ${reais(valor)} em ${mmm(ano, mes)}: estorna o adicional pago em ${mmm(de(alvo).ano, de(alvo).mes)}, que passa a contar como não pago (com o Fusex e a Pensão Militar devidos de novo).` });
    } else {
      atrasados.push({ ano, mes, valor, tipo: "indefinido", meses: [], explicacao: `Desconto do adicional de R$ ${reais(valor)} em ${mmm(ano, mes)} que não corresponde a um adicional pago nos meses anteriores: confira a que mês se refere.` });
      faltas.push(`Demonstrativo do desconto do adicional de R$ ${reais(valor)} feito em ${mmm(ano, mes)}: a que mês ele se refere (não corresponde ao adicional pago nos 3 meses anteriores). Carregue o demonstrativo, ou ajuste o recebido em “Lançar valor recebido” depois de prosseguir.`);
    }
  }

  // memória mês a mês
  const natalPorAno = new Map(plano.natalino.map((x) => [x.ano, x.valor]));
  const feriasPorMes = new Map(plano.ferias.map((x) => [k(x.ano, x.mes), x.valor]));
  const memoria: LinhaMemoria[] = plano.meses.map((m) => {
    const atrasado = alocado.get(k(m.ano, m.mes)) ?? 0;
    const diferenca = centavos(Math.max(0, (m.diferenca ?? 0) - atrasado));
    const z = (pct: number) => (dados.descontos === false ? 0 : centavos((diferenca * pct) / 100));
    const natal = m.mes === 12 ? natalPorAno.get(m.ano) ?? 0 : 0, ferias = feriasPorMes.get(k(m.ano, m.mes)) ?? 0;
    const fusex = z(3), pensao = z(pensaoDoMes(k(m.ano, m.mes))), pensao15 = dados.pensao15 ? z(1.5) : 0, dependente = z(depDoMes(k(m.ano, m.mes)));
    return { ano: m.ano, mes: m.mes, soldo: m.soldo, percentual: m.percentual, dias: m.dias, diasMes: m.diasMes, devido: m.devido ?? 0, recebidoFicha: m.recebido, atrasado, diferenca,
      natal, ferias, fusex, pensao, pensao15, dependente, liquido: centavos(diferenca + natal + ferias - fusex - pensao - pensao15 - dependente) };
  });
  const soma = (c: keyof LinhaMemoria) => centavos(memoria.reduce((s, l) => s + (l[c] as number), 0));
  const totais = { a03: soma("diferenca"), natal: soma("natal"), ferias: soma("ferias"), fusex: soma("fusex"), pensao: soma("pensao"), pensao15: soma("pensao15"), dependente: soma("dependente"), liquido: soma("liquido") };

  // o atrasado mostra que o direito começou depois do início informado: refaz a partir desse dia
  if (inicioPelaFolha) return analisarAdicHab({ ...e, inicio: inicioPelaFolha.data, pendenciasAnteriores: [...(e.pendenciasAnteriores ?? []),
    `O adicional atrasado de R$ ${reais(inicioPelaFolha.valor)} pago em ${mmm(inicioPelaFolha.ano, inicioPelaFolha.mes)} cobre o 1º mês só a partir de ${br(inicioPelaFolha.data)}: a análise considerou o direito desde esse dia (e não ${br(inicio)}). Confira a data da convocação ou da apresentação.`] });
  // os primeiros meses já foram pagos (na época ou por atrasado): o período da dívida começa no 1º mês com diferença
  const primeiroDevido = memoria.findIndex((l) => l.liquido > 0.005 || l.diferenca > 0.005);
  if (e.aparar !== false && primeiroDevido > 0) {
    const { ano: a0, mes: m0 } = memoria[primeiroDevido]!, novo = k(a0, m0);
    return analisarAdicHab({ ...e, inicio: `${a0}-${dd(m0)}-01`, aparar: false, inicioDireito: e.inicioDireito ?? inicio,
      atrasadosAnteriores: [...(e.atrasadosAnteriores ?? []), ...atrasados.filter((x) => x.meses.length && x.meses.every((m) => k(m.ano, m.mes) < novo))],
      pendenciasAnteriores: [...(e.pendenciasAnteriores ?? []), `De ${br(inicio)} a ${br(ultimoDia(de(novo - 1).ano, de(novo - 1).mes))} o adicional já foi pago (na época ou por atrasado): o período da dívida começa em ${mmm(a0, m0)}.`] });
  }
  pendencias.push(...(e.pendenciasAnteriores ?? []));

  // lançamentos digitados: o A03 inteiro do mês (ficha + atrasado − estorno) e os descontos do atrasado (recebidos) ou do estorno (devidos)
  const lancamentosDigitados: AnaliseAdicHab["lancamentosDigitados"] = [];
  const devidoAuto = (rubrica: string, m: number) => plano.devidos[rubrica]?.find((x) => k(x.ano, x.mes) === m)?.valor ?? 0;
  for (const [m, v] of [...alocado].sort((a, b) => a[0] - b[0])) {
    if (!v) continue;
    const { ano, mes } = de(m);
    lancamentosDigitados.push({ tipo: "recebido", ano, mes, rubrica: RUBRICA_ADIC_HAB, valor: centavos(Math.max(0, (ahFicha.get(m) ?? 0) + v)) });
    if (dados.descontos === false) continue;
    const pcts: [string, number][] = [[RUBRICA_FUSEX, 3], [RUBRICA_PMIL, pensaoDoMes(m)], ...(dados.pensao15 ? [[RUBRICA_PMIL_15, 1.5] as [string, number]] : []), ...(depDoMes(m) ? [[RUBRICA_FUSEX_DEP, depDoMes(m)] as [string, number]] : [])];
    for (const [rubrica, pct] of pcts) {
      if (v > 0) lancamentosDigitados.push({ tipo: "recebido", ano, mes, rubrica, valor: centavos((v * pct) / 100) });
      else lancamentosDigitados.push({ tipo: "devido", ano, mes, rubrica, valor: centavos(devidoAuto(rubrica, m) + (-v * pct) / 100) });
    }
  }

  // faixas do percentual da lei no período
  const faixas: AnaliseAdicHab["faixas"] = [];
  for (const l of memoria) {
    const ultima = faixas.at(-1);
    const dia = l.ano === +inicio.slice(0, 4) && l.mes === +inicio.slice(5, 7) ? inicio : `${l.ano}-${dd(l.mes)}-01`;
    if (ultima && ultima.percentual === l.percentual) ultima.ate = l.ano === +fim.slice(0, 4) && l.mes === +fim.slice(5, 7) ? fim : ultimoDia(l.ano, l.mes);
    else faixas.push({ de: dia, ate: l.ano === +fim.slice(0, 4) && l.mes === +fim.slice(5, 7) ? fim : ultimoDia(l.ano, l.mes), percentual: l.percentual, diferenca: null });
  }
  // percentual recebido: o adicional pago ÷ soldo, num mês cheio com ficha
  const mesRef = plano.meses.find((m) => m.recebido > 0 && soldoFicha.get(k(m.ano, m.mes)));
  // sem mês pago no período (só meses não pagos, como no caso Márcio Barbosa): o mês pago mais próximo, antes ou depois
  const foraRef = mesRef ? null : [...Array(12).keys()].flatMap((i) => [ini - 1 - i, fi + 1 + i]).find((m) => ahFicha.get(m) && soldoFicha.get(m));
  const percentualRecebido = mesRef ? Math.round((mesRef.recebido / soldoFicha.get(k(mesRef.ano, mesRef.mes))!) * 1000) / 10
    : foraRef ? Math.round((ahFicha.get(foraRef)! / soldoFicha.get(foraRef)!) * 1000) / 10 : null;
  for (const f of faixas) f.diferenca = percentualRecebido === null ? null : Math.round((f.percentual - percentualRecebido) * 10) / 10;

  // natalino explicado
  const natalino: NatalAnalisado[] = plano.natalino.map((n) => {
    const d13 = do13[n.ano] ?? null;
    return { ano: n.ano, diferenca: n.diferenca, avos: n.avos, avosMesesSoldo: n.avosSugeridos, pago13: d13?.pago ?? null, base13: d13?.base ?? null, valor: n.valor,
      explicacao: d13 && n.avos === 0 ? `O 13º de ${n.ano} (R$ ${reais(d13.pago)}) foi pago com ${d13.avos}/12 sobre a remuneração de ${MESES[d13.mesBase - 1]}/${n.ano} (R$ ${reais(d13.base)}), que já trazia o adicional devido (R$ ${reais(d13.adicional)}): não há diferença de natalino.`
        : d13 ? `O 13º de ${n.ano} foi pago com ${d13.avos}/12 (R$ ${reais(d13.pago)} sobre a remuneração de dezembro de R$ ${reais(d13.base)}), sem o novo percentual: diferença de dezembro R$ ${reais(n.diferenca)} × ${n.avos}/12.`
        : `Diferença de dezembro R$ ${reais(n.diferenca)} × ${n.avos}/12 (meses com soldo na ficha; o 13º pago não foi identificado na ficha: confira).` };
  });
  for (let ano = +inicio.slice(0, 4); ano <= +fim.slice(0, 4); ano++) {
    if (k(ano, 12) >= ini && k(ano, 12) <= fi && !plano.natalino.some((n) => n.ano === ano) && do13[ano])
      natalino.push({ ano, diferenca: 0, avos: do13[ano]!.avos, avosMesesSoldo: 0, pago13: do13[ano]!.pago, base13: do13[ano]!.base, valor: 0, explicacao: `O 13º de ${ano} (R$ ${reais(do13[ano]!.pago)}) já foi pago com o percentual devido em dezembro: não há diferença de natalino.` });
  }
  natalino.sort((a, b) => a.ano - b.ano);

  // documentos que faltam
  faltas.push(...faltasDasFichas(fichas, inicio, fim));
  const seguinte = +fim.slice(0, 4) + 1;
  if (seguinte <= +hoje.slice(0, 4) && !fichasAnos.includes(seguinte)) faltas.push(`Ficha financeira de ${seguinte} (o ano seguinte ao período): para conferir se houve retroativo (AR0003/A23) ou desconto (DR0003/G03) do adicional depois do período e se o novo percentual já foi implantado. ${COMO_FICHA}.`);
  if (!e.fim) faltas.push(`Fim do período pedido: não encontrado ${ONDE_LIDO}; a análise usou ${br(fimPedido)}. ${INFORME}.`);
  if (!dados.documento?.trim()) faltas.push(`Ato que reconheceu o direito (nº e data do BI, Adt ou despacho): não encontrado ${ONDE_LIDO}. ${INFORME}.`);
  if (!e.dataRequerimento) faltas.push(`Data do requerimento: não encontrada nas peças lidas. ${INFORME}.`);
  if (fimSugerido) pendencias.push(`O pedido vai até ${br(fimPedido)}, mas as fichas mostram o percentual antigo até ${br(fimSugerido)}: o período foi estendido até lá. A OM deve aditar o requerimento para incluir esse trecho (ou desmarque a extensão).`);
  else if (fimPossivel) pendencias.push(`As fichas mostram o percentual antigo até ${br(fimPossivel)}, depois do fim pedido (${br(fimPedido)}). O cálculo segue o pedido; se a OM aditar o requerimento, marque a extensão do período.`);
  if (!postosInformados.length && postos.length) pendencias.push(`Posto e promoções sugeridos pelo soldo das fichas: ${postos.map((p) => `${categoriaSoldo(p.categoria)!.nome} desde ${br(p.desde)}`).join("; ")}. Confira com as promoções do militar.`);
  const temDescontos = fichas.some((f) => f.descontos?.length);
  // conferência cruzada: Fusex da ficha já cobrado sobre o adicional devido num mês "não pago" = adicional pago com outro código
  const fusexFicha = porMes(fichas, CODIGOS_FUSEX, true);
  const suspeitos = memoria.filter((l) => {
    const m = k(l.ano, l.mes), fx = fusexFicha.get(m), b = base.get(m);
    return l.diferenca > 0.005 && l.dias === l.diasMes && fx && b && Math.abs(fx - centavos(((b + l.diferenca) * 3) / 100)) <= 0.05 && Math.abs(fx - centavos((b * 3) / 100)) > 0.05;
  });
  if (suspeitos.length) pendencias.push(`Em ${suspeitos.map((l) => mmm(l.ano, l.mes)).join(", ")}, o Fusex da ficha foi cobrado como se o adicional devido tivesse sido pago: confira se ele foi pago com outro código (o cálculo o trata como não pago).`);
  if (feriasSemReflexo.length) pendencias.push(`O adicional de férias de ${feriasSemReflexo.map((m) => mmm(de(m).ano, de(m).mes)).join(", ")} já foi pago com o adicional de habilitação devido (1/3 da remuneração com ele): sem diferença de férias nesse mês.`);
  if (fimServico) pendencias.push(`As fichas mostram o soldo até ${br(fimServico)} (licenciamento ou desligamento): o período vai até esse dia, e não até ${br(fimAntesDoServico)}. Confira a data no BI.`);
  if (dados.pensao === undefined && !pensaoDaFicha && dados.descontos !== false) pendencias.push(`Pensão Militar pela alíquota da lei de cada ano (9,5% em 2020; 10,5% a partir de 2021). ${temDescontos ? "A alíquota não foi identificada nos descontos da ficha" : "As fichas não trazem os descontos"}: se o militar contribui também com 1,5%, marque no quadro do adicional.`);
  if (!dados.fusexDependentes && !temDescontos && dados.descontos !== false) pendencias.push("Fusex de dependentes (0,4% ou 0,5%): não incluído. Se a ficha mostrar o desconto de dependente (ZM5/ZM7/ND0011), marque no quadro do adicional.");
  const nao = plano.alertas.filter((a) => a.codigo !== "POSSIVEL_DUPLICIDADE" && a.codigo !== "SOLDO_FICHA");
  alertas.push(...nao);
  pendencias.push(...plano.pendencias.filter((p) => !/^Confirme o posto|^Confira a Pensão Militar/.test(p)));

  // explicação sugerida (até 800 caracteres)
  const faixasTxt = faixas.map((f) => `${f.percentual}% de ${curta(f.de)} a ${curta(f.ate)}`).join(", ");
  const retro = atrasados.filter((a) => a.tipo === "majoracao" || a.tipo === "percentual-antigo");
  const inicioDireito = e.inicioDireito ?? inicio;
  const pctTxt = (p: number) => `${String(p).replace(".", ",")}%`;
  const intro = `O(a) militar concluiu com aproveitamento ${dados.curso?.trim() ? `o ${dados.curso.trim()}` : "o curso"}, equivalente a curso de ${TABELA_AH[tipo].nome.toLowerCase()} para fins do adicional de habilitação${dados.documento?.trim() ? ` (${dados.documento.trim()})` : ""}, com direito a contar de ${curta(inicioDireito)}.`;
  const reflexos = `${totais.natal ? ", com reflexo no adicional natalino" : ""}${totais.ferias ? `${totais.natal ? " e" : ", com reflexo"} no adicional de férias` : ""}`;
  let explicacao: string;
  if (percentualRecebido !== null && faixas.every((f) => f.diferenca === 0)) {
    // não é majoração: o percentual da lei foi pago, mas faltou o pagamento de alguns meses (caso Márcio Barbosa)
    const devidos = memoria.filter((l) => l.diferenca > 0.005);
    const lista = devidos.length > 4 ? `${mmm(devidos[0]!.ano, devidos[0]!.mes)} a ${mmm(devidos.at(-1)!.ano, devidos.at(-1)!.mes)}` : devidos.map((l) => mmm(l.ano, l.mes)).join(", ");
    const anteriores = (e.atrasadosAnteriores ?? []).filter((a) => a.tipo === "percentual-antigo");
    const outros = atrasados.filter((a) => a.tipo === "fora-do-periodo");
    const natal0 = natalino.filter((n) => n.valor === 0 && n.pago13);
    explicacao = intro
      + ` O adicional de ${pctTxt(percentualRecebido)} foi pago na folha${anteriores.length ? ` (${anteriores.map((a) => `${a.meses.length > 1 ? `${MESES[a.meses[0]!.mes - 1]} a ${mmm(a.meses.at(-1)!.ano, a.meses.at(-1)!.mes)}` : mmm(a.meses[0]!.ano, a.meses[0]!.mes)} pelo atrasado de ${mmm(a.ano, a.mes)}`).join("; ")})` : ""}, exceto em ${lista}, sem acerto posterior${outros.length ? ` (o atrasado de ${outros.map((a) => mmm(a.ano, a.mes)).join(", ")} refere-se a outros dias)` : ""}.`
      + (natal0.length ? ` O 13º de ${natal0.map((n) => n.ano).join(", ")} já foi pago com o adicional.` : "")
      + ` Resta o adicional de ${lista}${reflexos}, deduzidos os descontos de Fusex e Pensão Militar.`;
  } else explicacao = intro
    + (percentualRecebido !== null ? ` À época recebeu o adicional de ${pctTxt(percentualRecebido)}, e a diferença não foi paga no exercício.` : "")
    + ` Pela Lei nº 13.954/2019 (Anexo III), o percentual devido foi de ${faixasTxt}.`
    + (retro.length ? ` Parte foi paga depois em folha (${retro.map((a) => mmm(a.ano, a.mes)).join(", ")}) e foi abatida.` : "")
    + ` Resta a diferença de ${curta(inicio)} a ${curta(fim)}${reflexos}, deduzidos os descontos de Fusex e Pensão Militar.`;
  if (explicacao.length > 800) explicacao = `${explicacao.slice(0, 797)}...`;

  return {
    conferir, pronta: true, inicioDireito, inicio, fimPedido, fim, fimSugerido, fimPossivel, tipo, tipoNome: TABELA_AH[tipo].nome, percentualRecebido, faixas,
    postos: postos.map((p) => ({ ...p, nome: categoriaSoldo(p.categoria)!.nome })), postosSugeridos: !postosInformados.length && postos.length > 0,
    natalino, ferias: plano.ferias, atrasados, memoria, totais, dados, lancamentosDigitados, descontosDaFicha: { pensao: pensaoDaFicha, dependentes: dependentesDaFicha }, plano, faltas, pendencias, alertas,
    textos: { explicacao, documentos: plano.textos.documentos }, fichasAnos,
  };
}

/** Posições das rubricas usadas pela análise (as do cálculo automático: A03 1, A85 2, AD2 3; Z01 13, Z02 14...). */
const POSICOES_PADRAO: Record<string, number> = { [RUBRICA_ADIC_HAB]: 1, [RUBRICA_NATAL]: 2, [RUBRICA_FERIAS]: 3, [RUBRICA_FUSEX]: 13, [RUBRICA_PMIL]: 14, [RUBRICA_PMIL_15]: 15, [RUBRICA_FUSEX_DEP]: 17 };

/** Os lançamentos que ficarão no processo: os automáticos e, por cima, os recebidos digitados. */
export function lancamentosDaAnalise(a: AnaliseAdicHab, posicoes: Record<string, number> = POSICOES_PADRAO) {
  if (!a.plano) return [];
  const out = new Map<string, { tipo: "devido" | "recebido"; ano: number; mes: number; posicao: number; valor: number }>();
  const por = (tipo: "devido" | "recebido", lista: Record<string, { ano: number; mes: number; valor: number }[]>) => {
    for (const [r, l] of Object.entries(lista)) if (posicoes[r] !== undefined) for (const v of l) out.set(`${tipo}-${v.ano}-${v.mes}-${posicoes[r]}`, { tipo, ano: v.ano, mes: v.mes, posicao: posicoes[r]!, valor: v.valor });
  };
  por("devido", a.plano.devidos);
  por("recebido", a.plano.recebidos);
  for (const d of a.lancamentosDigitados) if (posicoes[d.rubrica] !== undefined) out.set(`${d.tipo}-${d.ano}-${d.mes}-${posicoes[d.rubrica]}`, { tipo: d.tipo, ano: d.ano, mes: d.mes, posicao: posicoes[d.rubrica]!, valor: d.valor });
  return [...out.values()];
}

/** Valor sem e com correção (série do sistema), pelo mesmo motor da emissão. */
export function valorDaAnalise(a: AnaliseAdicHab, indices: { ano: number; mes: number; percentual: number | string }[]) {
  if (!a.pronta || !a.inicio || !a.fim) return null;
  const rubricas = Object.entries(POSICOES_PADRAO).map(([codigo, posicao]) => ({ posicao, codigo, tipo: (posicao >= 13 ? "Despesa" : "Receita") as "Despesa" | "Receita" }));
  const r = calcular(montarEntrada(rubricas, lancamentosDaAnalise(a), indices, { inicio: a.inicio, fim: a.fim })).cpex;
  const ate = [...indices].filter((i) => i.percentual !== null && i.percentual !== "").sort((x, y) => y.ano * 100 + y.mes - (x.ano * 100 + x.mes))[0];
  return { semCorrecao: r.totalSemCorrecao, corrigido: r.importanciaBasicaTotalCorrigida, porRubrica: r.comCorrecao, ate: ate ? `${MESES[ate.mes - 1]}/${ate.ano}` : null };
}
