import { Image } from "lucide-react";

export default function App() {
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
      </section>
    </main>
  );
}
