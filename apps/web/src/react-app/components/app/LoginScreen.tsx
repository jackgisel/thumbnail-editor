import { useState, type FormEvent } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, errorMessage } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";
import { useAuth } from "./AppState";

export function LoginScreen() {
  const { login } = useAuth();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useDocumentTitle("Sign in");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      setError("Paste your access token to continue.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await login(token.trim());
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "That token didn't match. Check for extra spaces or an old token."
          : errorMessage(err),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="touch-targets flex min-h-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
            <KeyRound className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-50">Thumbnail Editor</h1>
            <p className="text-sm text-slate-400">Sign in to your library</p>
          </div>
        </div>
        <form
          onSubmit={submit}
          noValidate
          className="rounded-xl border border-slate-800 bg-[color:var(--color-panel)]/90 p-6"
        >
          <label htmlFor="token" className="block text-sm font-medium text-slate-200">
            Access token
          </label>
          <div className="mt-2 flex gap-2">
          <Input
            id="token"
            type="password"
            autoComplete="current-password"
            autoFocus
            spellCheck={false}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? "token-error token-help" : "token-help"}
            className="h-10 min-w-0 flex-1 font-mono shadow-none"
          />
          <Button type="submit" className="h-10 shrink-0" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {pending ? "Signing in…" : "Sign in"}
          </Button>
          </div>
          <p id="token-help" className="mt-2 text-xs leading-5 text-slate-400">
            It's the OWNER_TOKEN for this deployment. On your machine it's saved in{" "}
            <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-200">
              ~/.config/thumbnail-editor/token
            </code>
            .
          </p>
          {error && (
            <p id="token-error" role="alert" className="mt-3 text-sm text-rose-300">
              {error}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
