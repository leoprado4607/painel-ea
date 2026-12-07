"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Aviso } from "@/components/Aviso";
import { QuadroFeriasProporcionais } from "@/components/QuadroFeriasProporcionais";
import { QuadroTextosVerso } from "@/components/QuadroTextosVerso";
import { salvarIndenizFerias } from "@/lib/acoes/indeniz-ferias";
import type { DadosFeriasProporcionais } from "@/lib/ferias-proporcionais";
import { planoIndenizFerias, type DadosIndenizFerias, type PlanoIndenizFerias } from "@/lib/indeniz-ferias";
import { textosSugeridos, type TextosVerso } from "@/lib/textos-verso";

/**
 * "Lançar valor devido" da Indenização de Férias automática (lib/indeniz-ferias): datas da incorporação e da exclusão,
 * última remuneração (percentuais editáveis), pagamentos das fichas, cálculo e textos do verso.
 */
export function PainelIndenizFerias({ processoId, dados, plano, entrada, bloqueado }: {
  processoId: string; dados: DadosIndenizFerias; plano: PlanoIndenizFerias; bloqueado: boolean;
  entrada?: Omit<Parameters<typeof planoIndenizFerias>[0], "dados"> | null;
}) {
  const router = useRouter();
  const [d, setD] = useState<DadosIndenizFerias>(dados);
  const [vinculos, setVinculos] = useState<Record<string, boolean>>(Object.fromEntries(plano.pagamentos.map((p) => [p.chave, p.incluido])));
  const [usarTextos, setUsarTextos] = useState(false);
  const [textosEditados, setTextosEditados] = useState<TextosVerso | null>(dados.textosVerso ?? null);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [salvando, iniciar] = useTransition();

  const envio: DadosIndenizFerias = { ...d, vinculos };
  const aoVivo = useMemo(() => (entrada ? planoIndenizFerias({ ...entrada, dados: envio }) : plano),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entrada, plano, JSON.stringify(envio)]);
  const sugeridos = textosSugeridos(aoVivo.textos);
  const mudar = (campo: Partial<DadosFeriasProporcionais>) => setD((x) => ({ ...x, ...campo }));

  const salvar = () => iniciar(async () => {
    const r = await salvarIndenizFerias(processoId, envio, usarTextos, textosEditados);
    if (r.erro) return setMsg({ tipo: "erro", texto: r.erro });
    setMsg({ tipo: "ok", texto: "Dados salvos e cálculo refeito." });
    setUsarTextos(false);
    router.refresh();
  });

  return (
    <section className="cartao space-y-5" aria-labelledby="indeniz-ferias-titulo">
      <div>
        <h2 id="indeniz-ferias-titulo" className="text-lg font-semibold">Indenização de Férias: cálculo automático</h2>
        <p className="ajuda mt-1">
          Férias não gozadas na exclusão do serviço ativo: a última remuneração de um mês de efetivo serviço × meses/12 (e os períodos integrais),
          menos o já indenizado, na competência do mês da exclusão (A94; no protocolo do CPEx, saque A98). Verba indenizatória: sem Fusex, Pensão
          Militar nem IR. O adicional de férias proporcional segue em outro processo (Adicional de Férias, modo proporcional).
        </p>
      </div>

      <QuadroFeriasProporcionais id="if" d={d} mudar={mudar} plano={aoVivo} pagamentos={plano.pagamentos}
        vinculos={vinculos} aoVincular={(c, v) => setVinculos((x) => ({ ...x, [c]: v }))} rubrica={aoVivo.rubrica} bloqueado={bloqueado} />

      {(sugeridos.explicacao || sugeridos.documentos.length > 0 || textosEditados) && (
        <fieldset disabled={bloqueado}>
          <QuadroTextosVerso processoId={processoId} sugeridos={sugeridos} editados={textosEditados} aoEditar={setTextosEditados}
            usar={usarTextos} aoUsar={setUsarTextos} bloqueado={bloqueado} />
        </fieldset>
      )}

      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      {!bloqueado && (
        <div className="flex justify-end">
          <button className="botao" disabled={salvando} onClick={salvar}>{salvando ? "Salvando…" : "Salvar e recalcular"}</button>
        </div>
      )}
    </section>
  );
}
