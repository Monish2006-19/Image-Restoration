export default function IsolationProbe() {
  const isolated = globalThis.crossOriginIsolated === true;

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <section className="flex flex-col gap-3 text-center">
        <h1 className="text-2xl font-semibold">Cross-origin isolation check</h1>
        <p data-testid="isolation-result">
          crossOriginIsolated is {String(isolated)}
        </p>
      </section>
    </main>
  );
}
