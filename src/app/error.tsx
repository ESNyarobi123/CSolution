"use client"

import { useTransition } from "react"
import { Brand } from "@/components/ui"

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  const [pending,startTransition] = useTransition()
  return <main className="connection-error">
    <section className="panel">
      <Brand />
      <h1>Could not load the workspace</h1>
      <p>The connection may be temporarily unavailable. Try loading your latest shop records again.</p>
      <button className="button primary" disabled={pending} onClick={()=>startTransition(retry)}>
        {pending ? "Reconnecting…" : "Try again"}
      </button>
    </section>
  </main>
}
