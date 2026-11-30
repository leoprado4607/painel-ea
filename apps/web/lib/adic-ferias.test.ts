import { describe, expect, it } from "vitest";
import { planoAdicFerias, rubricasAdicFerias } from "./adic-ferias";
import type { FichaLida } from "./receitas";

const centavosTeste = (v: number) => Math.round(v * 100) / 100;
const meses = (v: Record<number, number>) => Array.from({ length: 12 }, (_, i) => v[i + 1] ?? 0);
const linha = (codigo: string, descricao: string, v: Record<number, number>) => ({ codigo, descricao, meses: meses(v) });
const todo = (a: number, b: number, mudaEm = 12) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1 >= mudaEm ? b : a]));

// caso real (anonimizado): 1º Sgt promovido a ST em 1º DEZ 25, férias de 08 DEZ 25 a 06 JAN 26, adicional pago em NOV/25
const ficha2025: FichaLida = {
  ano: 2025, sistema: "sippes", linhas: [
    linha("NR0001", "SOLDO", { ...todo(5730, 6447), 1: 5483, 2: 5483, 3: 5483 }),
    linha("NR0003", "ADICIONAL DE HABILITACAO", { ...todo(2578.5, 2901.15), 1: 2467.35, 2: 2467.35, 3: 2467.35 }),
    linha("NR0014", "ADICIONAL MILITAR", { ...todo(916.8, 1031.52), 1: 877.28, 2: 877.28, 3: 877.28 }),
    linha("NR0018", "SALARIO FAMILIA", todo(0.16, 0.16)),
    linha("NR0092", "ADICIONAL DE FERIAS", { 11: 3457.1 }),
    linha("NR0170", "AD C DISP MIL", { ...todo(1146, 2063.04), 1: 1096.6, 2: 1096.6, 3: 1096.6 }),
    linha("FR0085", "ADICIONAL NATAL 2PARC", { 12: 2071.41 }),
  ],
};
const ficha2026: FichaLida = {
  ano: 2026, sistema: "sippes", linhas: [
    linha("NR0001", "SOLDO", todo(6737, 6737)),
    linha("NR0003", "ADICIONAL DE HABILITACAO", todo(3031.65, 3031.65)),
    linha("NR0014", "ADICIONAL MILITAR", todo(1077.92, 1077.92)),
    linha("NR0170", "AD C DISP MIL", todo(2155.84, 2155.84)),
    linha("AR0004", "ADICIONAL DE PERMANENCIA", { 5: 478.11 }),
  ],
};
const base = {
  fichas: [ficha2025, ficha2026], dataRequerimento: "2026-06-11", periodoInicio: "2025-12-01", hoje: "2026-11-30",
  averbacao: "BI nº 205, de 06/11/2026, do 16º BI Mtz",
};
const dados = {
  inicioFerias: "2025-12-08", categoria: "s-ten", dataPromocao: "2025-12-01",
  atoPromocao: "BI nº 221, de 28/11/2025, do 16º BI Mtz", atoFerias: "BI nº 227, de 08/12/2025, do 16º BI Mtz",
};

describe("Adicional de Férias", () => {
  it("promoção antes do início das férias: 1/3 da remuneração de ST − o pago como 1º Sgt", () => {
    const p = planoAdicFerias({ ...base, dados });
    expect(p.remuneracao).toBe(12442.71);
    expect(p.devido).toBe(4147.57);
    expect(p.recebido).toBe(3457.1);
    expect(p.diferenca).toBe(690.47);
    expect(p.competencia).toEqual({ ano: 2025, mes: 12 });
    expect(p.mesPagamento).toEqual({ ano: 2025, mes: 11 });
    expect(p.categoriaPaga).toBe("1-sgt");
    expect(p.parcelas.map((x) => [x.id, x.percentual, x.devido])).toEqual([
      ["soldo", 100, 6447], ["habilitacao", 45, 2901.15], ["militar", 16, 1031.52], ["disponibilidade", 32, 2063.04],
    ]);
    expect(p.devidos).toEqual([{ ano: 2025, mes: 12, valor: 4147.57 }]);
    expect(p.recebidos).toEqual([{ ano: 2025, mes: 12, valor: 3457.1 }]);
    expect(p.rubrica).toBe("AD2 - ADICIONAL FERIAS");
    expect(p.alertas.map((a) => a.codigo)).toEqual([]);
    expect(p.textos.explicacao).toContain("promovido em 1º DEZ 25 à graduação de Subtenente");
    expect(p.textos.explicacao).toContain("com base na remuneração da graduação de Primeiro-Sargento");
    expect(p.textos.documentos).toEqual([dados.atoPromocao, dados.atoFerias, base.averbacao]);
    expect(p.prescricao?.limite).toBe("2030-12-08");
  });

  it("sem posto informado, sugere pelo soldo da ficha do mês de início", () => {
    const p = planoAdicFerias({ ...base, dados: { ...dados, categoria: undefined } });
    expect(p.categoria).toBe("s-ten");
    expect(p.categoriaSugerida).toBe(true);
    expect(p.diferenca).toBe(690.47);
  });

  it("promoção lançada com atraso: percentuais do 1º mês com o soldo novo e alerta quando não há", () => {
    // ficha de dezembro ainda com o soldo de 1º Sgt; janeiro já de ST (com o reajuste de 2026): percentuais de janeiro
    const atrasada: FichaLida = { ...ficha2025, linhas: ficha2025.linhas.map((l) => (["NR0001", "NR0003", "NR0014", "NR0170"].includes(l.codigo) ? { ...l, meses: l.meses.map((v, i) => (i === 11 ? l.meses[10]! : v)) } : l)) };
    const p = planoAdicFerias({ ...base, fichas: [atrasada, ficha2026], dados });
    expect(p.mesReferencia).toEqual({ ano: 2026, mes: 1 });
    expect(p.devido).toBe(4147.57);
    expect(p.alertas.map((a) => a.codigo)).not.toContain("SOLDO_DIVERGENTE");
    // sem a ficha seguinte: alerta, e o operador corrige o percentual da disponibilidade
    const q = planoAdicFerias({ ...base, fichas: [atrasada], dados });
    expect(q.alertas.map((a) => a.codigo)).toContain("SOLDO_DIVERGENTE");
    expect(q.devido).toBe(centavosTeste((6447 + 6447 * 0.45 + 6447 * 0.16 + 6447 * 0.2) / 3));
    const r = planoAdicFerias({ ...base, fichas: [atrasada], dados: { ...dados, percentuais: { disponibilidade: 32 } } });
    expect(r.devido).toBe(4147.57);
  });

  it("raio-X: 2/9 na ADX", () => {
    const rx: FichaLida = { ...ficha2025, linhas: ficha2025.linhas.map((l) => (l.codigo === "NR0092" ? { ...l, codigo: "NR0091", meses: meses({ 11: 2304.73 }) } : l)) };
    const p = planoAdicFerias({ ...base, fichas: [rx, ficha2026], dados: { ...dados, tipo: "rx" } });
    expect(p.devido).toBe(2765.05);
    expect(p.recebido).toBe(2304.73);
    expect(p.rubrica).toBe("ADX - FERIAS RX");
  });

  it("complemento pago em folha depois entra como recebido, com alerta", () => {
    const comFr: FichaLida = { ...ficha2026, linhas: [...ficha2026.linhas, linha("FR0092", "ADICIONAL DE FERIAS", { 3: 690.47 })] };
    const p = planoAdicFerias({ ...base, fichas: [ficha2025, comFr], dados });
    expect(p.recebido).toBe(4147.57);
    expect(p.alertas.map((a) => a.codigo)).toEqual(expect.arrayContaining(["COMPLEMENTO_PAGO", "SEM_DIFERENCA"]));
  });

  it("ligação dos pagamentos pelo operador e prescrição", () => {
    const p = planoAdicFerias({ ...base, dados: { ...dados, vinculos: { "2025-11-NR0092": false } } });
    expect(p.recebido).toBe(0);
    expect(p.alertas.map((a) => a.codigo)).toContain("PAGAMENTO_AUSENTE");
    const q = planoAdicFerias({ ...base, dataRequerimento: "2031-01-10", dados });
    expect(q.alertas.map((a) => a.codigo)).toContain("PRESCRITO");
    const r = planoAdicFerias({ ...base, hoje: "2025-12-20", dados });
    expect(r.alertas.map((a) => a.codigo)).toContain("NAO_E_DEA");
  });

  it("rubrica AD2 na posição 1 vazia", () => {
    expect(rubricasAdicFerias([{ posicao: 1, codigo: "", tipo: "Receita" }], "AD2 - ADICIONAL FERIAS"))
      .toEqual({ mudadas: [{ posicao: 1, codigo: "AD2 - ADICIONAL FERIAS", tipo: "Receita" }], posicao: 1 });
  });
});
