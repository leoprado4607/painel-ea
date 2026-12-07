"use server";
import { reconhecimentosDoOperador } from "@/lib/documentos-recentes";
import { sessao } from "@/lib/sessao";

/** Últimos BI de reconhecimento de dívida do operador, para o último documento dos textos do verso (lib/documentos-recentes). */
export async function reconhecimentosRecentes(processoId: string): Promise<string[]> {
  try {
    const { supabase, user } = await sessao();
    return await reconhecimentosDoOperador(supabase, user.id, processoId);
  } catch {
    return [];
  }
}
