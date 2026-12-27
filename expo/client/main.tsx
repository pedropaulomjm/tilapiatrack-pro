import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";
import { Desk } from "@/pages/Terminal";
import "./app.css";
import { localLink } from "./link";
import { platform } from "./platform";

const queryClient = new QueryClient();
const client = trpc.createClient({ links: [localLink] });

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={client} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light">
        <Toaster />
        <Desk platform={platform} />
      </ThemeProvider>
    </QueryClientProvider>
  </trpc.Provider>
);
