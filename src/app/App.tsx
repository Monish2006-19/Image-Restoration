import { Image } from "lucide-react";
import IsolationProbe from "./IsolationProbe";
import OpenCvProbe from "./OpenCvProbe";
import SettingsPage from "./SettingsPage";

export default function App() {
  const path = window.location.pathname;

  if (import.meta.env.DEV && path === "/__dev/isolation") {
    return <IsolationProbe />;
  }

  if (import.meta.env.DEV && path === "/__dev/opencv") {
    return <OpenCvProbe />;
  }

  if (path === "/settings") {
    return <SettingsPage />;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <section className="flex max-w-xl flex-col items-center gap-4 text-center">
        <Image aria-hidden="true" className="size-10 text-primary" />
        <h1 className="text-3xl font-semibold tracking-tight">
          Intelligent Image Restoration
        </h1>
        <p className="text-muted-foreground">
          A local-first workspace. Your images stay on this device.
        </p>
        <a className="text-sm text-primary underline" href="/settings">
          Settings
        </a>
        {import.meta.env.DEV ? (
          <a className="text-sm text-primary underline" href="/__dev/isolation">
            Development isolation check
          </a>
        ) : null}
      </section>
    </main>
  );
}
