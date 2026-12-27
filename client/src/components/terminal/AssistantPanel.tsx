import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

type ChatMessage = { role: "user" | "assistant"; content: string; model?: string; tools?: string[]; failed?: boolean };

/** `focus` descreve o que está na tela, para perguntas como "e essa empresa?". */
export function AssistantPanel({ focus }: { focus: string }) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "FABLE 5 online. Pergunte por texto ou pelo microfone sobre mercados, balanços, carteiras de clientes ou operações de M&A.",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const askMutation = trpc.terminal.ask.useMutation();
  const transcribeMutation = trpc.terminal.transcribe.useMutation();

  useEffect(() => {
    if (chatMessages.length > 1) chatEndRef.current?.scrollIntoView({ block: "nearest" });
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

      try {
        const result = await askMutation.mutateAsync({
          // Mantém apenas os últimos turnos para limitar o payload
          messages: nextMessages
            .slice(1)
            .filter(m => !m.failed)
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
    [askMutation, chatMessages, speak, focus]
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
  }, [isListening, sendMessage, stopListening, transcribeMutation]);

  return (
    <section className="flex h-[70vh] min-w-0 flex-col border border-amber-600/40 bg-neutral-950 2xl:sticky 2xl:top-2 2xl:h-[calc(100vh-7rem)]">
      <header className="flex items-center justify-between border-b border-neutral-800 px-3 py-1.5">
        <h2 className="text-xs font-bold text-amber-500">FABLE 5</h2>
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
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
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
                    <span className="mr-1 font-bold text-amber-500">FABLE5&gt;</span>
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
              title={isListening ? "Parar gravação" : "Falar com o Fable 5"}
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
                    : "Pergunte sobre mercado, empresas, carteiras ou operações"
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
