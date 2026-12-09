import { useEffect, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { AppShell } from "@/components/app/AppShell";
import { AuthProvider, LibraryProvider, useAuth } from "@/components/app/AppState";
import { LoginScreen } from "@/components/app/LoginScreen";
import { UploadProvider } from "@/components/library/UploadQueue";
import { UploadTray } from "@/components/library/UploadTray";
import { Button } from "@/components/ui/button";
import { ConfirmProvider } from "@/components/ui/dialog";
import { GeneratePage } from "@/pages/GeneratePage";
import { LibraryPage } from "@/pages/LibraryPage";
import { NewProjectPage } from "@/pages/NewProjectPage";
import { PhotosPage } from "@/pages/PhotosPage";
import { ProjectEditorPage } from "@/pages/ProjectEditorPage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { Link, matchPath, navigate, useLocation } from "@/lib/router";

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

function NotFound() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="text-center">
        <h1 className="text-lg font-semibold text-slate-50">Page not found</h1>
        <p className="mt-2 text-sm text-slate-400">There's nothing at this address.</p>
        <Button asChild className="mt-5" variant="secondary">
          <Link to="/library">Go to library</Link>
        </Button>
      </div>
    </div>
  );
}

function Routes() {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, "") || "/";

  let page: ReactNode;
  let m: Record<string, string> | null;
  if (path === "/") page = <Redirect to="/library" />;
  else if (path === "/library") page = <LibraryPage />;
  else if ((m = matchPath("/library/:id", path))) page = <LibraryPage detailId={m.id} />;
  else if (path === "/generate") page = <GeneratePage />;
  else if (path === "/photos") page = <PhotosPage />;
  else if ((m = matchPath("/photos/:id", path))) page = <PhotosPage detailId={m.id} />;
  else if (path === "/projects") page = <ProjectsPage />;
  else if (path === "/projects/new") page = <NewProjectPage />;
  else if ((m = matchPath("/projects/:id", path))) page = <ProjectEditorPage key={m.id} id={m.id} />;
  else page = <NotFound />;

  return <AppShell>{page}</AppShell>;
}

/** Stop a stray file drop from navigating the tab to the file. */
function useGlobalDropGuard() {
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);
}

function Gate() {
  const { status } = useAuth();
  useGlobalDropGuard();
  if (status === "checking") {
    return (
      <div className="flex h-full items-center justify-center text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
      </div>
    );
  }
  if (status === "unauthenticated") return <LoginScreen />;
  return (
    <LibraryProvider>
      <UploadProvider>
        <ConfirmProvider>
          <Routes />
          <UploadTray />
        </ConfirmProvider>
      </UploadProvider>
    </LibraryProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
