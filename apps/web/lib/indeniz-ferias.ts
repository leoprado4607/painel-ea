/**
 * Cálculo automático da "Indenização de Férias" (decisão de 30/11/2026): férias proporcionais (e períodos integrais) não
 * gozadas na exclusão do serviço ativo. Vale só para os processos criados a partir dessa data
 * (complementos.calculoAutomaticoIndenizFerias). As regras ficam em lib/ferias-proporcionais (as mesmas do adicional
 * proporcional, sem o terço): remuneração do último mês de efetivo serviço × meses/12, na competência do mês da exclusão.
 * Rubrica A94 (INDZ(REM) FERIAS); no protocolo online do CPEx, código A94 e saque A98, em protocolo separado do adicional
 * (AD2/AEL). Verba indenizatória: sem Fusex, Pensão Militar nem IR.
 */
import type { FichaLida } from "./receitas";
import { CODIGOS_VERBA, planoFeriasProporcionais, rubricaDaVerba, type DadosFeriasProporcionais, type PlanoFeriasProporcionais } from "./ferias-proporcionais";

export const ESPECIE_INDENIZ_FERIAS = "Indenização de Férias";
export const RUBRICA_INDENIZ_FERIAS = "A94 - INDZ(REM) FERIAS";
export const CODIGOS_INDENIZ_FERIAS = CODIGOS_VERBA.indenizacao;

export type DadosIndenizFerias = DadosFeriasProporcionais;
export type PlanoIndenizFerias = PlanoFeriasProporcionais & { rubrica: string };

/** O processo segue a automação: criado depois da mudança e com a espécie da indenização de férias. */
export function indenizFeriasAutomatico(p: { especie_divida?: string | null; complementos?: unknown }): boolean {
  const c = p.complementos as { calculoAutomaticoIndenizFerias?: unknown } | null | undefined;
  return p.especie_divida === ESPECIE_INDENIZ_FERIAS && c?.calculoAutomaticoIndenizFerias === true;
}

export function dadosIndenizFerias(complementos: unknown): DadosIndenizFerias {
  const d = (complementos as { indenizFerias?: unknown } | null | undefined)?.indenizFerias;
  return d && typeof d === "object" ? (d as DadosIndenizFerias) : {};
}

export function planoIndenizFerias(entrada: {
  fichas: FichaLida[]; dados: DadosIndenizFerias; dataRequerimento?: string | null; periodoInicio?: string | null;
  periodoFim?: string | null; averbacao?: string | null; hoje: string;
}): PlanoIndenizFerias {
  return { ...planoFeriasProporcionais({ ...entrada, verba: "indenizacao" }), rubrica: RUBRICA_INDENIZ_FERIAS };
}

export const rubricasIndenizFerias = (rubricas: { posicao: number; codigo: string; tipo: string }[]) => rubricaDaVerba(rubricas, RUBRICA_INDENIZ_FERIAS);
