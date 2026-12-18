import pg from "pg"
import type { Client } from "./db"

type Subscriber = {
  userId: string; admin: boolean; changed: () => void; disconnected: () => void
}
type Hub = { client: pg.Client | null; connecting: Promise<void> | null; subscribers: Set<Subscriber> }
const runtime = globalThis as typeof globalThis & { csolutionSaleEvents?: Hub }
const hub = runtime.csolutionSaleEvents ??= {client:null,connecting:null,subscribers:new Set<Subscriber>()}

function connect() {
  if (hub.client) return Promise.resolve()
  if (hub.connecting) return hub.connecting
  const client = new pg.Client({
    connectionString:process.env.DATABASE_URL,
    application_name:"csolution_sale_events",
    connectionTimeoutMillis:15000,
    keepAlive:true
  })
  let disconnected = false
  function disconnect(error?: Error) {
    if (disconnected) return
    disconnected = true
    if (hub.client===client) hub.client = null
    if (error) console.error("Live sale connection failed",error.message)
    for (const subscriber of hub.subscribers) subscriber.disconnected()
    hub.subscribers.clear()
    void client.end().catch(()=>undefined)
  }
  client.on("error",disconnect)
  client.on("end",()=>disconnect())
  client.on("notification",message=>{
    if (message.channel!=="csolution_sales") return
    let userId: unknown
    try { userId = JSON.parse(message.payload ?? "{}").userId }
    catch { return }
    if (typeof userId!=="string") return
    for (const subscriber of hub.subscribers) {
      if (subscriber.admin || subscriber.userId===userId) subscriber.changed()
    }
  })
  hub.connecting = client.connect()
    .then(()=>client.query("LISTEN csolution_sales"))
    .then(()=>{
      if (disconnected) throw new Error("Live sale connection closed during setup.")
      hub.client = client
    })
    .catch(async error=>{
      await client.end().catch(()=>undefined)
      throw error
    })
    .finally(()=>{ hub.connecting = null })
  return hub.connecting
}

export async function subscribeToSaleEvents(subscriber: Subscriber) {
  await connect()
  hub.subscribers.add(subscriber)
  return ()=>{ hub.subscribers.delete(subscriber) }
}

export async function publishSaleChange(db: Client, userId: string) {
  // PostgreSQL delivers this notification only after the sale transaction commits.
  await db.query("SELECT pg_notify('csolution_sales',$1)",[JSON.stringify({userId})])
}
