import { can } from "@/lib/access"
import { getUser } from "@/lib/auth"
import { subscribeToSaleEvents } from "@/lib/sale-events"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(request: Request) {
  const user = await getUser().catch(error=>{
    console.error("Live sale authentication failed",error instanceof Error ? error.message : error)
    return null
  })
  if (user===null) return Response.json({error:"Live updates are temporarily unavailable."},{status:503})
  if (!user) return Response.json({error:"Sign in again to continue."},{status:401})
  const admin = can(user.role,"reviewApprovals")
  if (!admin && !can(user.role,"requestApprovals")) {
    return Response.json({error:"Access denied."},{status:403})
  }
  let cancel = ()=>{}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder()
      let closed = false
      let unsubscribe = ()=>{}
      let heartbeat: ReturnType<typeof setInterval> | undefined
      let expiry: ReturnType<typeof setTimeout> | undefined
      const onAbort = ()=>stop()
      function stop(closeStream = true) {
        if (closed) return
        closed = true
        unsubscribe()
        clearInterval(heartbeat)
        clearTimeout(expiry)
        request.signal.removeEventListener("abort",onAbort)
        if (closeStream) {
          try { controller.close() } catch { /* The browser may have already cancelled the stream. */ }
        }
      }
      function send(value: string) {
        if (!closed) controller.enqueue(encoder.encode(value))
      }
      cancel = ()=>stop(false)
      request.signal.addEventListener("abort",onAbort,{once:true})
      if (request.signal.aborted) { stop(); return }
      void subscribeToSaleEvents({
        userId:user.id,admin,
        changed:()=>send("event: sale-change\ndata: {}\n\n"),
        disconnected:()=>stop()
      }).then(dispose=>{
        if (closed) { dispose(); return }
        unsubscribe = dispose
        send("retry: 3000\nevent: ready\ndata: {}\n\n")
        heartbeat = setInterval(()=>send(": heartbeat\n\n"),15000)
        // Reconnect periodically to recheck the session and current permissions.
        expiry = setTimeout(()=>stop(),240000)
      }).catch(error=>{
        console.error("Live sale stream failed",error instanceof Error ? error.message : error)
        stop()
      })
    },
    cancel() { cancel() }
  })
  return new Response(stream,{headers:{
    "Content-Type":"text/event-stream",
    "Cache-Control":"private, no-cache, no-store, no-transform",
    "X-Accel-Buffering":"no"
  }})
}
