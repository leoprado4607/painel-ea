import { describe, expect, it } from "vitest";
import { contarMeses, mesesContados } from "./ferias-proporcionais";
import { planoAdicFerias } from "./adic-ferias";
import { planoIndenizFerias } from "./indeniz-ferias";
import type { FichaLida } from "./receitas";

const meses = (v: Record<number, number>) => Array.from({ length: 12 }, (_, i) => v[i + 1] ?? 0);
const linha = (codigo: string, descricao: string, v: Record<number, number>) => ({ codigo, descricao, meses: meses(v) });
const de = (a: number, b: number, valor: number) => Object.fromEntries(Array.from({ length: b - a + 1 }, (_, i) => [a + i, valor]));

// caso real (anonimizado): Sd EV incorporado em 1º MAR 20 e licenciado em 13 JAN 21 (SIAPPES em 2020, SIPPES em 2021)
const f2020: FichaLida = {
  ano: 2020, sistema: "siappes", linhas: [
    linha("A01", "SOLDO", de(3, 12, 1078)),
    linha("A62", "GRAT REP 2%", { 12: 43.12 }),
    linha("A84", "ADIC NATAL-1 PAR", { 6: 377.3 }),
    linha("A85", "ADIC NATAL", { 11: 565.95 }),
    linha("A95", "AUX TRANSPORTE", { 5: 139.7, 7: 128.57, 8: 128.57, 9: 128.57, 10: 128.57 }),
    linha("AL0", "AD C DISP MIL", de(3, 12, 53.9)),
    linha("ZKC", "P MIL 9.5% RGPS", de(4, 12, 107.53)),
  ],
};
const f2021: FichaLida = {
  ano: 2021, sistema: "sippes", linhas: [
    linha("AR0001", "SOLDO", { 1: 467.13 }),
    linha("AR0014", "ADICIONAL MILITAR", { 1: 23.36 }),
    linha("ND0040", "PENSAO MILITAR", { 1: 51.5 }),
  ],
};
const entrada = {
  fichas: [f2020, f2021], dataRequerimento: "2025-12-10", periodoInicio: "2020-03-01", periodoFim: "2021-01-13", hoje: "2026-11-30",
  averbacao: "BI nº 52, de 19/03/2026, do 7º BE Cmb",
};
const dados = {
  inicioPeriodo: "2020-03-01", dataExclusao: "2021-01-13", motivo: "licenciamento" as const,
  atoIncorporacao: "BI nº 40, de 02/03/2020, do 7º BE Cmb", atoExclusao: "BI nº 8, de 13/01/2021, do 7º BE Cmb",
};

describe("Férias proporcionais", () => {
  it("conta os meses: a fração de 15 dias ou mais vira mês", () => {
    expect(contarMeses("2020-03-01", "2021-01-13")).toEqual({ meses: 10, dias: 13 });
    expect(mesesContados(contarMeses("2020-03-01", "2021-01-13"))).toBe(10);
    expect(mesesContados(contarMeses("2020-03-01", "2021-01-15"))).toBe(11);
    expect(contarMeses("2020-03-01", "2021-02-28")).toEqual({ meses: 12, dias: 0 });
    expect(contarMeses("2020-08-17", "2021-02-10")).toEqual({ meses: 5, dias: 25 });
  });

  it("Sd EV licenciado: indenização de 10/12 da remuneração de dezembro", () => {
    const p = planoIndenizFerias({ ...entrada, dados });
    expect(p.mesReferencia).toEqual({ ano: 2020, mes: 12 });
    expect(p.categoria).toBe("sd-ev");
    expect(p.parcelas.map((x) => [x.id, x.percentual, x.devido])).toEqual([["soldo", 100, 1078], ["disponibilidade", 5, 53.9]]);
    expect(p.remuneracao).toBe(1131.9);
    expect(p.meses).toBe(10);
    expect(p.devido).toBe(943.25);
    expect(p.recebido).toBe(0);
    expect(p.diferenca).toBe(943.25);
    expect(p.competencia).toEqual({ ano: 2021, mes: 1 });
    expect(p.devidos).toEqual([{ ano: 2021, mes: 1, valor: 943.25 }]);
    expect(p.rubrica).toBe("A94 - INDZ(REM) FERIAS");
    expect(p.prescricao?.limite).toBe("2026-01-13");
    expect(p.alertas.map((a) => a.codigo)).toEqual([]);
    expect(p.textos.explicacao).toContain("foi incorporado em 1º MAR 20 e foi licenciado em 13 JAN 21, com dez meses");
    expect(p.textos.explicacao).toContain("na proporção de 10/12 da remuneração");
    expect(p.textos.explicacao).toContain("remuneração de DEZ/2020");
    expect(p.textos.documentos).toEqual([dados.atoIncorporacao, dados.atoExclusao, "DIEx nº 131-ASSE1/SSEF/SEF, de 13 ABR 21", entrada.averbacao]);
  });

  it("Sd EV licenciado: adicional de 1/3 × 10/12, no modo proporcional do Adicional de Férias", () => {
    const p = planoAdicFerias({ ...entrada, dados: { ...dados, modo: "proporcional" } });
    expect(p.remuneracao).toBe(1131.9);
    expect(p.devido).toBe(314.42);
    expect(p.diferenca).toBe(314.42);
    expect(p.rubrica).toBe("AD2 - ADICIONAL FERIAS");
    expect(p.competencia).toEqual({ ano: 2021, mes: 1 });
    expect(p.alertas.map((a) => a.codigo)).toEqual([]);
    expect(p.textos.explicacao).toContain("Faz jus ao adicional de férias proporcional, de um terço da remuneração na proporção de 10/12");
  });

  it("2ª baixa: 11 meses e 19 dias contam 12/12, com base em janeiro (SIPPES)", () => {
    const f2021b: FichaLida = {
      ano: 2021, sistema: "sippes", linhas: [
        linha("NR0001", "SOLDO", { 1: 1078 }), linha("NR0170", "AD C DISP MIL", { 1: 53.9 }),
        linha("AR0001", "SOLDO", { 2: 682.73 }), linha("AR0170", "AD C DISP MIL", { 2: 34.14 }),
      ],
    };
    const d = { ...dados, dataExclusao: "2021-02-19" };
    const e = { ...entrada, fichas: [f2020, f2021b], periodoFim: "2021-02-19" };
    const p = planoIndenizFerias({ ...e, dados: d });
    expect(p.contagem).toEqual({ meses: 11, dias: 19 });
    expect(p.meses).toBe(12);
    expect(p.mesReferencia).toEqual({ ano: 2021, mes: 1 });
    expect(p.remuneracao).toBe(1131.9);
    expect(p.devido).toBe(1131.9);
    expect(p.alertas.map((a) => a.codigo)).toEqual([]);
    expect(p.textos.explicacao).toContain("com doze meses de efetivo serviço");
    expect(planoAdicFerias({ ...e, dados: { ...d, modo: "proporcional" } }).devido).toBe(377.3);
    // mais de 12 meses: só o período em curso, com alerta
    const longo = planoIndenizFerias({ ...e, dados: { ...d, inicioPeriodo: "2019-03-01" } });
    expect(longo.meses).toBe(12);
    expect(longo.alertas.map((a) => a.codigo)).toContain("PERIODO_INTEGRAL");
  });

  it("pagamento já feito, exclusão disciplinar, prescrição e meses corrigidos", () => {
    const pago: FichaLida = { ...f2021, linhas: [...f2021.linhas, linha("AR0094", "INDENIZACAO DE FERIAS", { 3: 500 })] };
    const p = planoIndenizFerias({
      ...entrada, fichas: [f2020, pago], dataRequerimento: "2026-02-01",
      dados: { ...dados, exclusaoDisciplinar: true, meses: 11 },
    });
    expect(p.recebido).toBe(500);
    expect(p.devido).toBe(1037.58);
    expect(p.diferenca).toBe(537.58);
    expect(p.alertas.map((a) => a.codigo)).toEqual(["MESES_CORRIGIDOS", "SEM_DIREITO", "JA_PAGO", "PRESCRITO"]);
  });

  it("forma de desligamento: desincorporação (só indenização), anulação (nada), falecimento (sucessores)", () => {
    const codigos = (verba: "adicional" | "indenizacao", motivo: "desincorporacao" | "anulacao" | "falecimento") => (verba === "adicional"
      ? planoAdicFerias({ ...entrada, dados: { ...dados, motivo, modo: "proporcional" } })
      : planoIndenizFerias({ ...entrada, dados: { ...dados, motivo } })).alertas.map((a) => a.codigo);
    expect(codigos("indenizacao", "desincorporacao")).toEqual([]);
    expect(codigos("adicional", "desincorporacao")).toEqual(["SEM_DIREITO"]);
    expect(codigos("indenizacao", "anulacao")).toEqual(["SEM_DIREITO"]);
    expect(codigos("adicional", "falecimento")).toEqual([]);
    expect(planoIndenizFerias({ ...entrada, dados: { ...dados, motivo: "falecimento" } }).textos.explicacao).toContain("Seus sucessores fazem jus à indenização");
  });

  it("soldo regular depois da exclusão e a outra verba paga", () => {
    const seguiu: FichaLida = { ...f2021, linhas: [...f2021.linhas, linha("NR0001", "SOLDO", { 2: 1078, 3: 1078 }), linha("AR0096", "INDNZ AD FERIAS", { 2: 300 })] };
    const p = planoIndenizFerias({ ...entrada, fichas: [f2020, seguiu], dados });
    expect(p.alertas.map((a) => a.codigo)).toEqual(["SERVICO_APOS_EXCLUSAO", "OUTRA_VERBA_PAGA"]);
    expect(p.alertas[0]!.descricao).toContain("a partir de 02/2021");
  });
});
