export default function ShareNotFound() {
  return (
    <main className="flex h-full items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <h1 className="text-sm font-semibold text-zinc-100">This link is not available</h1>
        <p className="mt-2 text-xs text-zinc-500">It may have expired or been revoked. Ask whoever sent it for a new one.</p>
      </div>
    </main>
  );
}
