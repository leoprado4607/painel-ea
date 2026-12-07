"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Aviso } from "@/components/Aviso";
import { QuadroTextosVerso } from "@/components/QuadroTextosVerso";
import { textosSugeridos, type TextosVerso } from "@/lib/textos-verso";
import { salvarAdicFerias } from "@/lib/acoes/adic-ferias";
import { planoAdicFerias, type DadosAdicFerias, type PlanoAdicFerias } from "@/lib/adic-ferias";
import { formatarReais } from "@/lib/dinheiro";
import { categoriaSoldo, SOLDOS } from "@/lib/soldos";
import { MESES_CURTOS } from "@/lib/tipos";
import { QuadroFeriasProporcionais } from "@/components/QuadroFeriasProporcionais";

const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const R = (v: number | null) => (v === null ? "—" : `R$ ${formatarReais(v)}`);
const mes = (m: { ano: number; mes: number } | null) => (m ? `${MESES_CURTOS[m.mes - 1]}/${m.ano}` : "—");

/**
 * "Lançar valor devido" do Adicional de Férias automático (lib/adic-ferias): início das férias, posto devido, parcelas
 * da remuneração do mês de início (percentuais editáveis), ligação dos adicionais pagos nas fichas, cálculo e textos.
 */
export function PainelAdicFerias({ processoId, dados, plano, entrada, bloqueado }: {
  processoId: string; dados: DadosAdicFerias; plano: PlanoAdicFerias; bloqueado: boolean;
  /** O que o cálculo usa além do quadro (fichas, requerimento…): o cálculo e os textos são refeitos na tela, antes de salvar. */
  entrada?: Omit<Parameters<typeof planoAdicFerias>[0], "dados"> | null;
}) {
  const router = useRouter();
  const [d, setD] = useState<DadosAdicFerias>(dados);
  const [vinculos, setVinculos] = useState<Record<string, boolean>>(Object.fromEntries(plano.pagamentos.map((p) => [p.chave, p.incluido])));
  const [usarTextos, setUsarTextos] = useState(false);
  const [textosEditados, setTextosEditados] = useState<TextosVerso | null>(dados.textosVerso ?? null);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [salvando, iniciar] = useTransition();

  const envio: DadosAdicFerias = { ...d, vinculos };
  // cálculo refeito a cada mudança do quadro (sem esperar o salvar)
  const aoVivo = useMemo(() => (entrada ? planoAdicFerias({ ...entrada, dados: envio }) : plano),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entrada, plano, JSON.stringify(envio)]);
  const sugeridos = textosSugeridos(aoVivo.textos);
  const mudar = (campo: Partial<DadosAdicFerias>) => setD((x) => ({ ...x, ...campo }));
  const mudarPercentual = (id: string, v: string) => setD((x) => {
    const p = { ...(x.percentuais ?? {}) };
    if (v === "") delete p[id]; else p[id] = Number(v.replace(",", "."));
    return { ...x, percentuais: p };
  });

  const salvar = () => iniciar(async () => {
    const r = await salvarAdicFerias(processoId, envio, usarTextos, textosEditados);
    if (r.erro) return setMsg({ tipo: "erro", texto: r.erro });
    setMsg({ tipo: "ok", texto: "Dados salvos e cálculo refeito." });
    setUsarTextos(false);
    router.refresh();
  });

  const linha = (rotulo: string, valor: string) => (
    <div className="flex justify-between gap-3 border-b border-borda py-1.5 text-sm last:border-0">
      <span className="text-suave">{rotulo}</span><span className="text-right font-semibold tabular-nums">{valor}</span>
    </div>
  );
  const fracao = aoVivo.tipo === "rx" ? "2/9" : "1/3";
  const proporcional = d.modo === "proporcional" && aoVivo.proporcional ? aoVivo.proporcional : null;
  const posto = aoVivo.categoria ? categoriaSoldo(aoVivo.categoria)?.nome ?? "—" : "—";

  return (
    <section className="cartao space-y-5" aria-labelledby="adic-ferias-titulo">
      <div>
        <h2 id="adic-ferias-titulo" className="text-lg font-semibold">Adicional de Férias: cálculo automático da diferença</h2>
        <p className="ajuda mt-1">
          Um terço da remuneração do mês de início das férias (art. 80 do Decreto 4.307/2002), no posto/graduação devido naquele mês, menos o
          adicional já pago, na competência do mês de início (AD2; raio-X: 2/9 na ADX). Fusex e Pensão Militar não incidem. Corrigido como as
          demais espécies.
        </p>
      </div>

      <div className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2" role="radiogroup" aria-label="Situação das férias">
        <label className="flex items-center gap-2"><input type="radio" name="af-modo" disabled={bloqueado} checked={d.modo !== "proporcional"} onChange={() => mudar({ modo: "gozo" })} />Férias gozadas: diferença do adicional pago</label>
        <label className="flex items-center gap-2"><input type="radio" name="af-modo" disabled={bloqueado} checked={d.modo === "proporcional"} onChange={() => mudar({ modo: "proporcional" })} />Férias proporcionais na exclusão (licenciamento, inatividade)</label>
      </div>

      {proporcional && (
        <QuadroFeriasProporcionais id="af-prop" d={d} mudar={mudar} plano={proporcional} pagamentos={plano.proporcional?.pagamentos ?? proporcional.pagamentos}
          vinculos={vinculos} aoVincular={(c, v) => setVinculos((x) => ({ ...x, [c]: v }))} rubrica={aoVivo.rubrica} bloqueado={bloqueado} />
      )}

      {!proporcional && (<>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="rotulo-secao">Cálculo</h3>
          {linha("Posto/graduação devido", `${posto}${aoVivo.categoriaSugerida ? " (pela ficha)" : ""}`)}
          {linha("Soldo da tabela", R(aoVivo.soldo))}
          {linha("Remuneração do mês de início", R(aoVivo.remuneracao))}
          {linha(`Devido (${fracao})`, R(aoVivo.devido))}
          {linha("Recebido", `${R(aoVivo.recebido)}${aoVivo.mesPagamento ? ` (${mes(aoVivo.mesPagamento)}${aoVivo.categoriaPaga && aoVivo.categoriaPaga !== aoVivo.categoria ? `, ${categoriaSoldo(aoVivo.categoriaPaga)!.nome}` : ""})` : ""}`)}
          {linha("Diferença (sem correção)", R(aoVivo.diferenca))}
          {linha("Competência", mes(aoVivo.competencia))}
          {linha("Rubrica", aoVivo.rubrica)}
          {aoVivo.prescricao && linha("Limite da prescrição (5 anos do início)", br(aoVivo.prescricao.limite))}
        </div>
        <div>
          <h3 className="rotulo-secao">Remuneração do mês de início{aoVivo.mesReferencia && aoVivo.competencia && aoVivo.mesReferencia.mes !== aoVivo.competencia.mes ? ` (percentuais de ${mes(aoVivo.mesReferencia)})` : ""}</h3>
          {aoVivo.parcelas.length === 0 ? (
            <p className="text-sm text-suave">Informe o início das férias e envie a ficha financeira desse mês.</p>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-suave"><th className="py-1 font-normal">Parcela</th><th className="py-1 text-right font-normal">Ficha</th><th className="py-1 text-right font-normal">% do soldo</th><th className="py-1 text-right font-normal">Devido</th></tr></thead>
              <tbody>
                {aoVivo.parcelas.map((p) => (
                  <tr key={p.id} className="border-t border-borda">
                    <td className="py-1">{p.nome}</td>
                    <td className="py-1 text-right tabular-nums">{formatarReais(p.valorFicha)}</td>
                    <td className="py-1 text-right">
                      {p.id === "soldo" ? "100" : (
                        <>
                          <label className="sr-only" htmlFor={`af-pct-${p.id}`}>Percentual do soldo: {p.nome}</label>
                          <input id={`af-pct-${p.id}`} className="entrada w-20 py-0.5 text-right" inputMode="decimal" disabled={bloqueado}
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
          <p className="ajuda mt-1">O percentual vem da ficha; corrija só se a ficha ainda estiver no posto anterior (a compensação por disponibilidade muda com o posto e é irredutível: vale o maior percentual já alcançado). Salário-família não entra.</p>
        </div>
      </div>

      </>)}

      <fieldset disabled={bloqueado} className="space-y-5">
        {!proporcional && (<>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="af-inicio" className="rotulo">Início das férias (BI da concessão)</label>
            <input id="af-inicio" type="date" className="entrada" value={d.inicioFerias ?? ""} onChange={(e) => mudar({ inicioFerias: e.target.value })} />
          </div>
          <div>
            <label htmlFor="af-cat" className="rotulo">Posto/graduação no início das férias</label>
            <select id="af-cat" className="entrada" value={d.categoria ?? ""} onChange={(e) => mudar({ categoria: e.target.value })}>
              <option value="">Pelo soldo da ficha</option>
              {SOLDOS.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="af-promo" className="rotulo">Data da promoção (se houver)</label>
            <input id="af-promo" type="date" className="entrada" value={d.dataPromocao ?? ""} onChange={(e) => mudar({ dataPromocao: e.target.value })} />
          </div>
        </div>
        <div className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2" role="radiogroup" aria-label="Tipo de férias">
          <label className="flex items-center gap-2"><input type="radio" name="af-tipo" checked={d.tipo !== "rx"} onChange={() => mudar({ tipo: "normal" })} />Férias regulamentares (1/3)</label>
          <label className="flex items-center gap-2"><input type="radio" name="af-tipo" checked={d.tipo === "rx"} onChange={() => mudar({ tipo: "rx" })} />Férias de raio-X (2/9)</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="af-ato-ferias" className="rotulo">BI da concessão das férias (nº e data)</label>
            <input id="af-ato-ferias" className="entrada" maxLength={100} value={d.atoFerias ?? ""} placeholder="Ex.: BI nº 227, de 08/12/2025, do 16º BI Mtz" onChange={(e) => mudar({ atoFerias: e.target.value })} />
          </div>
          <div>
            <label htmlFor="af-ato-promo" className="rotulo">BI da promoção (nº e data)</label>
            <input id="af-ato-promo" className="entrada" maxLength={100} value={d.atoPromocao ?? ""} placeholder="Ex.: BI nº 221, de 28/11/2025, do 16º BI Mtz" onChange={(e) => mudar({ atoPromocao: e.target.value })} />
          </div>
        </div>
        <p className="ajuda">Férias em parcelas: informe o início da parcela em que o adicional foi pago (em regra, a 1ª). Férias adiadas: vale o início efetivo, publicado no BI da concessão. Ao salvar, o início e o fim da dívida (Informações) passam ao mês de início das férias.</p>

        <div>
          <h3 className="rotulo-secao">Adicional de férias nas fichas financeiras</h3>
          {plano.pagamentos.length === 0 ? (
            <p className="text-sm text-suave">Nenhum adicional de férias (NR0092/AD2, NR0091/ADX ou atrasados) nas fichas enviadas.</p>
          ) : (
            <ul className="divide-y divide-borda border border-borda">
              {plano.pagamentos.map((p) => (
                <li key={p.chave} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={vinculos[p.chave] ?? false} onChange={(e) => setVinculos((v) => ({ ...v, [p.chave]: e.target.checked }))} />
                    <span><b>{MESES_CURTOS[p.mes - 1]}/{p.ano}</b> · {p.codigo}{p.descricao !== p.codigo ? ` – ${p.descricao}` : ""}</span>
                  </label>
                  <span className="tabular-nums">R$ {formatarReais(p.valor)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="ajuda mt-1">Marque o adicional pago por estas férias (e algum complemento já pago em folha); os demais são de outras férias.</p>
        </div>

        </>)}

        {(sugeridos.explicacao || sugeridos.documentos.length > 0 || textosEditados) && (
          <QuadroTextosVerso processoId={processoId} sugeridos={sugeridos} editados={textosEditados} aoEditar={setTextosEditados}
            usar={usarTextos} aoUsar={setUsarTextos} bloqueado={bloqueado} />
        )}
      </fieldset>

      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      {!bloqueado && (
        <div className="flex justify-end">
          <button className="botao" disabled={salvando} onClick={salvar}>{salvando ? "Salvando…" : "Salvar e recalcular"}</button>
        </div>
      )}
    </section>
  );
}
