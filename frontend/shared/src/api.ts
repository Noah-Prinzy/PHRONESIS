export type ServiceStatus = 'ok' | 'down' | 'not configured'

export interface Health {
  status: 'ok'
  database: ServiceStatus
  engine: 'ok' | 'down'
}

/** The one API client both apps use. Every request goes to the backend, never to the engine directly. */
export function createApi(baseUrl: string) {
  return {
    async health(): Promise<Health> {
      const res = await fetch(`${baseUrl}/health`)
      if (!res.ok) throw new Error(`Backend answered ${res.status}`)
      return res.json() as Promise<Health>
    },
  }
}
