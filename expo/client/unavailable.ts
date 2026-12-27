/** Recursos que dependem do servidor completo. */
export async function transcribeAudio() {
  return { error: "Este navegador não reconhece voz. Use Chrome, Edge ou Safari.", code: "SERVICE_ERROR" as const };
}

export async function invokeLLM(): Promise<never> {
  throw new Error("IA não configurada");
}
