import Anthropic from "@anthropic-ai/sdk";
import { getCode } from "./platform";

/** No expo.app a chave fica na função do servidor; o navegador só envia o código de acesso. */
export const anthropic = () =>
  new Anthropic({
    apiKey: "no-servidor",
    baseURL: `${window.location.origin}/api/ai`,
    defaultHeaders: { "x-access-code": getCode() },
    dangerouslyAllowBrowser: true,
  });
export const hasAnthropic = () => !!getCode();
export const MISSING_KEY = "Informe o código de acesso da IA";
export const AUTH_ERROR = "Código de acesso inválido";
