"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Volume2, VolumeX } from "lucide-react"

type Sound = "request" | "approved" | "rejected"

function chime(context: AudioContext, sound: Sound) {
  const notes = sound==="rejected" ? [523.25,392] : sound==="approved" ? [783.99,1046.5] : [659.25,880]
  notes.forEach((frequency,index)=>{
    const start = context.currentTime + 0.01 + index*0.18
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = "sine"
    oscillator.frequency.setValueAtTime(frequency,start)
    gain.gain.setValueAtTime(0,start)
    gain.gain.linearRampToValueAtTime(0.09,start+0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001,start+0.28)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.onended = ()=>{ oscillator.disconnect(); gain.disconnect() }
    oscillator.start(start)
    oscillator.stop(start+0.3)
  })
}

export function useNotificationSound(userId: string, available: boolean) {
  const [enabled,setEnabled] = useState(true)
  const [ready,setReady] = useState(false)
  const [supported,setSupported] = useState(true)
  const context = useRef<AudioContext | null>(null)
  const enabledRef = useRef(true)
  const active = useRef(false)
  const storageKey = `csolution:notification-sound:${userId}`

  const close = useCallback(()=>{
    const current = context.current
    context.current = null
    if (current && current.state!=="closed") void current.close().catch(()=>undefined)
  },[])

  const unlock = useCallback(async()=>{
    if (!active.current || !enabledRef.current) return
    try {
      if (!context.current || context.current.state==="closed") {
        const Audio = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!Audio) { setSupported(false); return }
        const current = new Audio()
        context.current = current
        current.onstatechange = ()=>{
          if (active.current && context.current===current) setReady(current.state==="running")
        }
      }
      const current = context.current
      if (current.state!=="running") await current.resume()
      if (active.current && enabledRef.current && context.current===current) setReady(current.state==="running")
      return current.state==="running" ? current : undefined
    } catch {
      if (active.current) setReady(false)
    }
  },[])

  useEffect(()=>{
    active.current = available
    if (!available) return
    try { enabledRef.current = localStorage.getItem(storageKey)!=="off" } catch { enabledRef.current = true }
    setEnabled(enabledRef.current)
    setSupported(Boolean(window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext))
    const activate = (event: Event)=>{
      if (event.target instanceof Element && event.target.closest("[data-notification-sound]")) return
      if (event instanceof KeyboardEvent && event.key!=="Enter" && event.key!==" ") return
      void unlock()
    }
    // Unlock only in a user gesture; browsers can block automatic audio playback.
    document.addEventListener("click",activate,true)
    document.addEventListener("keydown",activate,true)
    return ()=>{
      active.current = false
      document.removeEventListener("click",activate,true)
      document.removeEventListener("keydown",activate,true)
      close()
    }
  },[available,storageKey,close,unlock])

  const toggle = useCallback(()=>{
    if (enabledRef.current && context.current?.state==="running") {
      enabledRef.current = false
      setEnabled(false)
      setReady(false)
      close()
      try { localStorage.setItem(storageKey,"off") } catch { /* Sound still works when browser storage is unavailable. */ }
      return
    }
    enabledRef.current = true
    setEnabled(true)
    try { localStorage.setItem(storageKey,"on") } catch { /* Keep the preference for this visit. */ }
    void unlock().then(current=>{
      if (current && enabledRef.current && context.current===current) chime(current,"request")
    }).catch(()=>{ if (active.current) setReady(false) })
  },[storageKey,close,unlock])

  const play = useCallback((sound: Sound)=>{
    const current = context.current
    if (!active.current || !enabledRef.current || !current || current.state!=="running") return
    try { chime(current,sound) } catch { /* Visual notifications remain available if audio fails. */ }
  },[])

  return {enabled,ready,supported,toggle,play}
}

export function NotificationSoundButton({ enabled,ready,supported,toggle }: ReturnType<typeof useNotificationSound>) {
  const playing = enabled && ready
  const label = !supported ? "Notification sound is unavailable in this browser" : playing ? "Mute notification sound" : "Enable notification sound"
  return <button type="button" data-notification-sound className={`icon-btn notification-sound ${playing ? "sound-on" : ""}`}
    aria-label={label} title={label} aria-pressed={playing} disabled={!supported} onClick={toggle}>
    {playing ? <Volume2 size={19} /> : <VolumeX size={19} />}
    {!playing && supported && <span>Enable sound</span>}
  </button>
}
