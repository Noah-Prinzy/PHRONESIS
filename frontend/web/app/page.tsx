import { createApi, en, type Health } from "@phronesis/shared"

// A placeholder until the Onboarding / Home / Account pages exist: it proves
// the web app reaches the backend, and the backend reaches the database and engine.
export const dynamic = "force-dynamic"

const api = createApi(process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000")

async function load(): Promise<Health | null> {
  try {
    return await api.health()
  } catch {
    return null
  }
}

export default async function Page() {
  const health = await load()
  const rows: [string, string][] = [
    [en.status.backend, health ? "ok" : "down"],
    [en.status.database, health?.database ?? "unknown"],
    [en.status.engine, health?.engine ?? "unknown"],
  ]

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <h1 className="font-heading text-sm font-semibold tracking-[0.18em] text-brand uppercase">
          {en.status.title}
        </h1>
        <dl className="flex flex-col divide-y divide-border bg-card ring-1 ring-foreground/5">
          {rows.map(([name, state]) => (
            <div key={name} className="flex items-center justify-between px-5 py-4">
              <dt className="text-sm text-muted-foreground">{name}</dt>
              <dd
                className={
                  "text-[0.625rem] font-semibold tracking-widest uppercase " +
                  (state === "ok" ? "text-brand" : "text-destructive")
                }
              >
                {state}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </main>
  )
}
