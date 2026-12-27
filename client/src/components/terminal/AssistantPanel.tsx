import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { findAsset, parseNavigation, type Command } from "@shared/commands";
import type { Quote } from "../../../../server/marketData";
import type { Platform } from "@/lib/platform";
import { trpc } from "@/lib/trpc";
import { inputClass, num, price, stamp } from "./ui";

type ChatMessage = { role: "user" | "assistant"; content: string; model?: string; tools?: string[]; failed?: boolean; local?: boolean };

const AI_HELLO = "FABLE 5 online. Pergunte por texto ou pelo microfone sobre mercados, balanços, carteiras de clientes ou operações de M&A.";
const COMMANDS_HELLO = "Comandos por voz ou texto: \"abrir Petrobras\", \"comparar Vale\", \"mostrar juros\", \"cotação do dólar\".";

/** `focus` descreve o que está na tela, para perguntas como "e essa empresa?". */
export function AssistantPanel({ focus, quotes, onCommand, platform }: { focus: string; quotes: Quote[]; onCommand: (c: Command) => void; platform?: Platform }) {
  // Sem servidor próprio, a IA depende de chave configurada no site e do código de acesso de quem usa
  const [available, setAvailable] = useState(!platform);
  const [code, setCode] = useState(platform?.getCode() ?? "");
  const [codeText, setCodeText] = useState("");
  useEffect(() => void platform?.aiAvailable().then(setAvailable, () => setAvailable(false)), [platform]);
  const ai = available && (!platform || !!code);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const askMutation = trpc.terminal.ask.useMutation();
  const transcribeMutation = trpc.terminal.transcribe.useMutation();

  useEffect(() => {
    if (chatMessages.length) chatEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [chatMessages, askMutation.isPending]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceOutput || typeof window.speechSynthesis === "undefined") return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "pt-BR";
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
    },
    [voiceOutput]
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || askMutation.isPending) return;

      const nextMessages: ChatMessage[] = [...chatMessages, { role: "user", content }];
      setChatMessages(nextMessages);
      setChatInput("");

      const command = parseNavigation(content, quotes);
      if (command || !ai) {
        const reply = command ? "Pronto, está na tela." : localAnswer(content, quotes);
        if (command) onCommand(command);
        setChatMessages(prev => [...prev.slice(0, -1), { role: "user", content, local: true }, { role: "assistant", content: reply, local: true }]);
        speak(reply);
        return;
      }

      try {
        const result = await askMutation.mutateAsync({
          // Mantém apenas os últimos turnos para limitar o payload
          messages: nextMessages
            .filter(m => !m.failed && !m.local)
            .slice(-20)
            .map(({ role, content }) => ({ role, content })),
          focus,
        });
        setChatMessages(prev => [...prev, { role: "assistant", content: result.reply, model: result.model, tools: result.tools }]);
        speak(result.reply);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha ao consultar o Fable 5";
        setChatMessages(prev => [
          ...prev,
          { role: "assistant", content: `Não consegui responder: ${message}`, failed: true },
        ]);
      }
    },
    [askMutation, chatMessages, speak, focus, quotes, onCommand, ai]
  );

  // ===== Entrada por voz =====
  const stopListening = useCallback(() => {
    recognitionRef.current?.stop?.();
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(async () => {
    if (isListening) {
      stopListening();
      return;
    }

    const SpeechRecognitionImpl =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognitionImpl) {
      // Reconhecimento nativo do navegador (Chrome/Edge)
      const recognition = new SpeechRecognitionImpl();
      recognition.lang = "pt-BR";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: any) => {
        const transcript = event.results[0]?.[0]?.transcript as string | undefined;
        if (transcript) {
          void sendMessage(transcript);
        }
      };
      recognition.onerror = (event: any) => {
        if (event.error !== "aborted") {
          toast.error("Não consegui captar o áudio. Tente novamente.");
        }
        setIsListening(false);
      };
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      return;
    }

    if (platform) {
      toast.error("Este navegador não reconhece voz. Use Chrome, Edge ou Safari.");
      return;
    }

    // Fallback: gravar com MediaRecorder e transcrever no servidor (Whisper)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = reader.result as string;
          const base64 = dataUrl.split(",")[1];
          try {
            const result = await transcribeMutation.mutateAsync({
              audioBase64: base64,
              mimeType: blob.type,
              language: "pt",
            });
            if (result.text.trim()) {
              void sendMessage(result.text);
            } else {
              toast.error("Nenhuma fala detectada.");
            }
          } catch {
            toast.error("Falha na transcrição do áudio.");
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
      toast.info("Gravando... clique no microfone novamente para enviar.");
    } catch {
      toast.error("Microfone indisponível ou permissão negada.");
    }
  }, [isListening, sendMessage, stopListening, transcribeMutation, platform]);

  return (
    <section className="flex h-[380px] min-w-0 flex-col border border-amber-600/40 bg-neutral-950 2xl:sticky 2xl:top-2 2xl:h-[calc(100vh-8.5rem)]">
      <header className="flex items-center justify-between border-b border-neutral-800 px-3 py-1.5">
        <h2 className="text-xs font-bold text-amber-500">{ai ? "FABLE 5" : "COMANDOS DE VOZ"}</h2>
            <button
              onClick={() => {
                if (voiceOutput) window.speechSynthesis?.cancel();
                setVoiceOutput(!voiceOutput);
              }}
              className="flex items-center gap-1 text-xs text-neutral-400 hover:text-amber-400"
              title={voiceOutput ? "Desativar voz" : "Ativar voz"}
            >
              {voiceOutput ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              VOZ {voiceOutput ? "ON" : "OFF"}
            </button>
      </header>
          {platform && available && !code && (
            <form className="flex gap-2 border-b border-neutral-800 p-2" onSubmit={e => { e.preventDefault(); platform.setCode(codeText.trim()); setCode(codeText.trim()); setCodeText(""); }}>
              <input type="password" aria-label="Código de acesso da IA" placeholder="Código de acesso para ativar o Fable 5" className={inputClass} value={codeText} onChange={e => setCodeText(e.target.value)} />
              <button className="text-xs text-amber-400">Ativar</button>
            </form>
          )}
          {platform && !available && <p className="border-b border-neutral-800 px-3 py-2 text-[11px] text-neutral-500">Comandos fixos. O Fable 5 (IA) não está ativado neste site.</p>}
          {platform && ai && <button className="border-b border-neutral-800 px-3 py-1 text-left text-[11px] text-neutral-500 hover:text-amber-400" onClick={() => { platform.setCode(""); setCode(""); }}>Sair do Fable 5 neste navegador</button>}
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            <p className="text-xs leading-relaxed text-neutral-400">{ai ? AI_HELLO : COMMANDS_HELLO}</p>
            {chatMessages.map((message, index) => (
              <div key={index} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded px-3 py-2 text-xs leading-relaxed ${
                    message.role === "user"
                      ? "bg-amber-950/60 text-amber-100"
                      : "border border-neutral-800 bg-neutral-900 text-neutral-200"
                  }`}
                >
                  {message.role === "assistant" && (
                    <span className="mr-1 font-bold text-amber-500">{message.local ? "TERMINAL" : "FABLE5"}&gt;</span>
                  )}
                  {message.content}
                  {message.model && (
                    <span className="mt-1 block text-[10px] text-neutral-500">
                      {message.model}{message.tools?.length ? `, consultou ${message.tools.join(", ")}` : ""}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {askMutation.isPending && (
              <div className="flex justify-start">
                <div className="rounded border border-neutral-800 bg-neutral-900 px-3 py-2 text-xs text-neutral-400">
                  <span className="font-bold text-amber-500">FABLE5&gt;</span> analisando
                  <span className="animate-pulse">▮</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            className="flex items-center gap-2 border-t border-neutral-800 p-2"
            onSubmit={event => {
              event.preventDefault();
              void sendMessage(chatInput);
            }}
          >
            <button
              type="button"
              onClick={() => void startListening()}
              disabled={transcribeMutation.isPending}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded border ${
                isListening
                  ? "border-red-500 bg-red-950 text-red-400 animate-pulse"
                  : "border-neutral-700 text-neutral-400 hover:border-amber-500 hover:text-amber-400"
              }`}
              title={isListening ? "Parar gravação" : "Falar"}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              value={chatInput}
              onChange={event => setChatInput(event.target.value)}
              placeholder={
                isListening
                  ? "Ouvindo..."
                  : transcribeMutation.isPending
                    ? "Transcrevendo áudio..."
                    : ai ? "Pergunte sobre mercado, empresas, carteiras ou operações" : "Abrir Petrobras, cotação do dólar..."
              }
              className="h-9 flex-1 rounded border border-neutral-700 bg-black px-3 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={askMutation.isPending || !chatInput.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-amber-600 bg-amber-950/50 text-amber-400 hover:bg-amber-900/50 disabled:opacity-40"
              title="Enviar"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
    </section>
  );
}

function localAnswer(text: string, quotes: Quote[]): string {
  const q = findAsset(text, quotes);
  if (!q) return 'Não reconheci o comando. Tente "abrir Petrobras", "mostrar juros" ou "cotação da Vale".';
  const move = q.changePct === null ? "" : q.changePct === 0 ? ", estável" : `, ${q.changePct > 0 ? "alta" : "queda"} de ${num(Math.abs(q.changePct))}%`;
  return `${q.name}: ${price(q.price)} ${q.currency === "USX" ? "centavos de dólar" : q.currency}${move}. Último negócio: ${stamp(q.asOf)}.`;
}
