import { describe, expect, it } from "vitest";
import { ultimosDocumentos, ultimosReconhecimentos } from "./documentos-recentes";

describe("últimos documentos do operador", () => {
  it("do mais recente para o mais antigo, sem repetir e no máximo 6", () => {
    expect(ultimosDocumentos(["BI 10\nBI 11", null, "<b>bi  10</b>\nBI 12", "", "BI 13\nBI 14", "BI 15\nBI 16"]))
      .toEqual(["BI 10", "BI 11", "BI 12", "BI 13", "BI 14", "BI 15"]);
  });
  it("sem documentos anteriores, nenhuma opção", () => {
    expect(ultimosDocumentos([null, ""])).toEqual([]);
  });
});

describe("últimos BI de reconhecimento de dívida (07/12/2026)", () => {
  it("o último documento de cada cálculo, sem repetir e no máximo 5", () => {
    const diex = "DIEx nº 995";
    expect(ultimosReconhecimentos([
      `${diex}
BI 157 - promoção
BI 162 - Reconhecimento de dívida`, "BI 1", `${diex}
<b>bi 162 - reconhecimento de dívida</b>`,
      `${diex}
BI 170`, `${diex}
BI 171`, `${diex}
BI 172`, `${diex}
BI 173`, `${diex}
BI 174`,
    ])).toEqual(["BI 162 - Reconhecimento de dívida", "BI 170", "BI 171", "BI 172", "BI 173"]);
  });
});
