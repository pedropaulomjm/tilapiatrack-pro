import Anthropic from "@anthropic-ai/sdk";
import { ENV } from "./_core/env";

let client: Anthropic | null = null;
export const anthropic = () => (client ??= new Anthropic({ apiKey: ENV.anthropicApiKey }));
export const hasAnthropic = () => !!ENV.anthropicApiKey;
export const MISSING_KEY = "Configure ANTHROPIC_API_KEY no servidor para ativar o Fable 5";
export const AUTH_ERROR = "ANTHROPIC_API_KEY inválida";
