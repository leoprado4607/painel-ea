"use client";
import type { DadosFeriasProporcionais, PlanoFeriasProporcionais } from "@/lib/ferias-proporcionais";
import { formatarReais } from "@/lib/dinheiro";
import { categoriaSoldo, SOLDOS } from "@/lib/soldos";
import { MESES_CURTOS } from "@/lib/tipos";

const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const R = (v: number | null) => (v === null ? "—" : `R$ ${formatarReais(v)}`);
const mes = (m: { ano: number; mes: number } | null) => (m ? `${MESES_CURTOS[m.mes - 1]}/${m.ano}` : "—");

/**
 * Quadro comum das férias proporcionais na exclusão (lib/ferias-proporcionais): resumo do cálculo, parcelas da última
 * remuneração (percentuais editáveis), datas, atos e pagamentos das fichas. Usado no Adicional de Férias (modo
 * proporcional) e na Indenização de Férias; quem o usa guarda o estado e salva.
 */
export function QuadroFeriasProporcionais({ id, d, mudar, plano, pagamentos, vinculos, aoVincular, rubrica, bloqueado }: {
  id: string; d: DadosFeriasProporcionais; mudar: (c: Partial<DadosFeriasProporcionais>) => void;
  plano: PlanoFeriasProporcionais; pagamentos: PlanoFeriasProporcionais["pagamentos"];
  vinculos: Record<string, boolean>; aoVincular: (chave: string, v: boolean) => void; rubrica: string; bloqueado: boolean;
}) {
  const adicional = plano.verba === "adicional";
  const posto = plano.categoria ? categoriaSoldo(plano.categoria)?.nome ?? "—" : "—";
  const avos = plano.meses !== null ? plano.periodosIntegrais * 12 + plano.meses : null;
  const linha = (rotulo: string, valor: string) => (
    <div className="flex justify-between gap-3 border-b border-borda py-1.5 text-sm last:border-0">
      <span className="text-suave">{rotulo}</span><span className="text-right font-semibold tabular-nums">{valor}</span>
    </div>
  );
  const mudarPercentual = (pid: string, v: string) => {
    const p = { ...(d.percentuais ?? {}) };
    if (v === "") delete p[pid]; else p[pid] = Number(v.replace(",", "."));
    mudar({ percentuais: p });
  };
  const numero = (v: string) => (v.trim() === "" ? undefined : Number(v));

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="rotulo-secao">Cálculo</h3>
          {linha("Período", plano.inicio && plano.fim ? `${br(plano.inicio)} a ${br(plano.fim)}` : "—")}
          {linha("Tempo de efetivo serviço", plano.contagem ? `${plano.contagem.meses} meses e ${plano.contagem.dias} dias` : "—")}
          {linha("Proporção", avos !== null ? `${avos}/12` : "—")}
          {linha("Posto/graduação", `${posto}${plano.categoriaSugerida ? " (pela ficha)" : ""}`)}
          {linha(`Remuneração de ${mes(plano.mesReferencia)} (último mês)`, R(plano.remuneracao))}
          {linha(`Devido${adicional ? " (1/3)" : ""}`, R(plano.devido))}
          {linha("Recebido", R(plano.recebido))}
          {linha("Diferença (sem correção)", R(plano.diferenca))}
          {linha("Competência", mes(plano.competencia))}
          {linha("Rubrica", rubrica)}
          {plano.prescricao && linha("Limite da prescrição (5 anos da exclusão)", br(plano.prescricao.limite))}
        </div>
        <div>
          <h3 className="rotulo-secao">Última remuneração{plano.mesReferencia ? ` (${mes(plano.mesReferencia)})` : ""}</h3>
          {plano.parcelas.length === 0 ? (
            <p className="text-sm text-suave">Informe a data da exclusão e envie a ficha financeira do último mês de serviço.</p>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-suave"><th className="py-1 font-normal">Parcela</th><th className="py-1 text-right font-normal">Ficha</th><th className="py-1 text-right font-normal">% do soldo</th><th className="py-1 text-right font-normal">Devido</th></tr></thead>
              <tbody>
                {plano.parcelas.map((p) => (
                  <tr key={p.id} className="border-t border-borda">
                    <td className="py-1">{p.nome}</td>
                    <td className="py-1 text-right tabular-nums">{formatarReais(p.valorFicha)}</td>
                    <td className="py-1 text-right">
                      {p.id === "soldo" ? "100" : (
                        <>
                          <label className="sr-only" htmlFor={`${id}-pct-${p.id}`}>Percentual do soldo: {p.nome}</label>
                          <input id={`${id}-pct-${p.id}`} className="entrada w-20 py-0.5 text-right" inputMode="decimal" disabled={bloqueado}
                            value={d.percentuais?.[p.id] ?? ""} placeholder={String(p.percentual).replace(".", ",")}
                            onChange={(e) => mudarPercentual(p.id, e.target.value)} />
                        </>
                      )}
                    </td>
                    <td className="py-1 text-right tabular-nums">{formatarReais(p.devido)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="ajuda mt-1">Base: a última remuneração de um mês de efetivo serviço (DIEx 373-SEF, de 22 DEZ 24): soldo da tabela e adicionais mensais. Ficam fora salário-família, auxílios, adicional natalino e a Grat Rep eventual.</p>
        </div>
      </div>

      <fieldset disabled={bloqueado} className="space-y-5">
        <div className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3" role="radiogroup" aria-label="Motivo da exclusão">
          <label className="flex items-center gap-2"><input type="radio" name={`${id}-motivo`} checked={(d.motivo ?? "licenciamento") === "licenciamento"} onChange={() => mudar({ motivo: "licenciamento" })} />Licenciamento</label>
          <label className="flex items-center gap-2"><input type="radio" name={`${id}-motivo`} checked={d.motivo === "inatividade"} onChange={() => mudar({ motivo: "inatividade" })} />Inatividade (reserva/reforma)</label>
          <label className="flex items-center gap-2"><input type="radio" name={`${id}-motivo`} checked={d.motivo === "outro"} onChange={() => mudar({ motivo: "outro" })} />Outra exclusão</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-inicio`} className="rotulo">{(d.motivo ?? "licenciamento") === "licenciamento" ? "Data de incorporação" : "Início do período aquisitivo"}</label>
            <input id={`${id}-inicio`} type="date" className="entrada" value={d.inicioPeriodo ?? ""} onChange={(e) => mudar({ inicioPeriodo: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-fim`} className="rotulo">Data da exclusão</label>
            <input id={`${id}-fim`} type="date" className="entrada" value={d.dataExclusao ?? ""} onChange={(e) => mudar({ dataExclusao: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-cat`} className="rotulo">Posto/graduação da última remuneração</label>
            <select id={`${id}-cat`} className="entrada" value={d.categoria ?? ""} onChange={(e) => mudar({ categoria: e.target.value })}>
              <option value="">Pelo soldo da ficha</option>
              {SOLDOS.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-meses`} className="rotulo">Meses proporcionais (corrigir)</label>
            <input id={`${id}-meses`} className="entrada" inputMode="numeric" value={d.meses ?? ""} placeholder={plano.contagem ? String(plano.meses ?? "") : ""}
              onChange={(e) => mudar({ meses: numero(e.target.value) })} />
          </div>
          <div>
            <label htmlFor={`${id}-integrais`} className="rotulo">Períodos integrais não gozados</label>
            <input id={`${id}-integrais`} className="entrada" inputMode="numeric" value={d.periodosIntegrais ?? ""} placeholder="0"
              onChange={(e) => mudar({ periodosIntegrais: numero(e.target.value) })} />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={d.exclusaoDisciplinar === true} onChange={(e) => mudar({ exclusaoDisciplinar: e.target.checked })} />
            Excluído a bem da disciplina ou por deserção
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-ato-inc`} className="rotulo">BI da incorporação (nº e data)</label>
            <input id={`${id}-ato-inc`} className="entrada" maxLength={100} value={d.atoIncorporacao ?? ""} placeholder="Ex.: BI nº 40, de 02/03/2020, do 7º BE Cmb" onChange={(e) => mudar({ atoIncorporacao: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-ato-exc`} className="rotulo">BI da exclusão (nº e data)</label>
            <input id={`${id}-ato-exc`} className="entrada" maxLength={100} value={d.atoExclusao ?? ""} placeholder="Ex.: BI nº 8, de 13/01/2021, do 7º BE Cmb" onChange={(e) => mudar({ atoExclusao: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-ato-dir`} className="rotulo">Documento que reconheceu o direito</label>
            <input id={`${id}-ato-dir`} className="entrada" maxLength={100} value={d.atoDireito ?? ""}
              placeholder={(d.motivo ?? "licenciamento") === "licenciamento" ? "DIEx nº 131-ASSE1/SSEF/SEF, de 13 ABR 21" : ""} onChange={(e) => mudar({ atoDireito: e.target.value })} />
          </div>
        </div>
        <p className="ajuda">
          1/12 por mês de efetivo serviço; a fração igual ou superior a 15 dias conta como mês (MP 2.215-10, art. 9º, § 1º). Períodos integrais: só os
          anos completos cujas férias não foram gozadas nem indenizadas. Ao salvar, o período da dívida (Informações) vai da incorporação à exclusão,
          como pede o CPEx; o adicional (AD2, saque AEL) e a indenização (A94, saque A98) seguem em processos separados.
        </p>

        <div>
          <h3 className="rotulo-secao">{adicional ? "Adicional de férias" : "Indenização de férias"} nas fichas financeiras</h3>
          {pagamentos.length === 0 ? (
            <p className="text-sm text-suave">Nenhum pagamento {adicional ? "de adicional de férias" : "de indenização de férias"} nas fichas enviadas.</p>
          ) : (
            <ul className="divide-y divide-borda border border-borda">
              {pagamentos.map((p) => (
                <li key={p.chave} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={vinculos[p.chave] ?? false} onChange={(e) => aoVincular(p.chave, e.target.checked)} />
                    <span><b>{MESES_CURTOS[p.mes - 1]}/{p.ano}</b> · {p.codigo}{p.descricao !== p.codigo ? ` – ${p.descricao}` : ""}</span>
                  </label>
                  <span className="tabular-nums">R$ {formatarReais(p.valor)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="ajuda mt-1">Marque o que já foi pago por estas férias; os demais são de outras férias.</p>
        </div>
      </fieldset>
    </div>
  );
}
