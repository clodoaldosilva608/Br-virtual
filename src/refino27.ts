// Refino 27 — segurança, moderação local e privacidade por desenho.
// Sem conta real, sem rede, sem storage e sem dado pessoal neste núcleo.
export interface PrivacyState27 {
  account: "nenhuma"; network: false; storage: false; personalData: false;
  locationSharing: false; analytics: false; retention: "sessao-efemera";
}
export const PRIVACY27: PrivacyState27 = {
  account: "nenhuma", network: false, storage: false, personalData: false,
  locationSharing: false, analytics: false, retention: "sessao-efemera",
};
export type ReportReason27 = "conteudo-inadequado" | "ponto-incorreto" | "acessibilidade" | "seguranca" | "outro";
export interface LocalReport27 { id: string; reason: ReportReason27; targetId: string; createdAtS: number; status: "registrado-local"; personalData: false }
export function redact27(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removido]")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[documento removido]")
    .replace(/(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9?\d{4}[-\s]?\d{4}\b/g, "[telefone removido]")
    .slice(0, 240);
}
export function createLocalReport27(reason: ReportReason27, targetId: string, nowS: number, freeText = ""): LocalReport27 & { note: string } {
  const safeTarget = targetId.replace(/[^\w:-]/g, "").slice(0, 64) || "sem-alvo";
  return {
    id: `local-${Math.max(0, Math.floor(nowS))}-${safeTarget}`,
    reason, targetId: safeTarget, createdAtS: Math.max(0, nowS),
    status: "registrado-local", personalData: false,
    note: freeText ? redact27(freeText) : "Denúncia só nesta sessão; nada foi enviado nem gravado.",
  };
}
export function canActivate27(input: { accepted: boolean; officialAuthorization?: boolean; isPublicOffice?: boolean; contentReviewed?: boolean }): { allowed: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!input.accepted) missing.push("aceite registrado de quem responde pelo ponto");
  if (input.isPublicOffice && !input.officialAuthorization) missing.push("autorização oficial da repartição");
  if (!input.contentReviewed) missing.push("conteúdo/fluxo fornecido e conferido pelo responsável");
  return { allowed: missing.length === 0, missing };
}
export function safetyChecklist27(): string[] {
  return [
    "Sem conta real, senha, documento ou dado pessoal neste núcleo.",
    "Sem rede, storage, analytics ou compartilhamento de localização.",
    "Presença comercial/repartição desativada sem aceite; repartição exige autorização oficial.",
    "Denúncia local efêmera com redação de email/documento/telefone.",
    "Nenhuma transação, protocolo, agendamento ou integração é executada aqui.",
  ];
}
