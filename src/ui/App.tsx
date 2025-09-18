import { useCallback, useEffect, useRef, useState } from 'react'
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'

type Message = {
  id: string
  role: 'user' | 'model' | 'meta'
  text: string
}

const SERVER_BASE = import.meta.env.VITE_SERVER_BASE ?? 'http://localhost:8000'
const MODEL = 'gemini-live-2.5-flash-preview'

type LiveSession = {
  sendClientContent: (data: {
    turns: Array<{ role: 'user' | 'model'; parts: Array<{ text?: string }> }>
    turnComplete?: boolean
  }) => void
  sendRealtimeInput: (data: {
    media?: { data?: string; mimeType?: string; displayName?: string }
    audio?: { data?: string; mimeType?: string }
    video?: { data?: string; mimeType?: string }
    audioStreamEnd?: boolean
    text?: string
    activityStart?: any
    activityEnd?: any
  }) => void
  close: () => void
}

export function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [connecting, setConnecting] = useState(false)
  const [connected, setConnected] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [cycleCount, setCycleCount] = useState(0)
  const [videosThisCycle, setVideosThisCycle] = useState(0)
  const [totalVideos, setTotalVideos] = useState(0)
  const [lastCycleTime, setLastCycleTime] = useState<string>('–')
  const [lastResponseMs, setLastResponseMs] = useState<number | null>(null)
  const [avgResponseMs, setAvgResponseMs] = useState<number | null>(null)
  const [frameInterval, setFrameInterval] = useState<number>(3)
  const sessionRef = useRef<LiveSession | null>(null)
  const pendingModelTextRef = useRef<string>('')
  const responseTimesRef = useRef<number[]>([])
  const requestStartRef = useRef<number | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<Blob[]>([])
  const uploadInProgressRef = useRef<boolean>(false)
  const cycleIntervalRef = useRef<number | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const maxMilestoneNumberRef = useRef<number>(1)
  const chunkRecorderRef = useRef<MediaRecorder | null>(null)
  const chunkTimerRef = useRef<number | null>(null)
  const sendingInFlightRef = useRef<boolean>(false)
  const chunkMimeRef = useRef<string>('video/webm;')
  const [reportMarkdown, setReportMarkdown] = useState<string | null>(null)

  type Milestone = { id: string; name: string; description: string; url: string; completed: boolean }
  type Room = { id: string; milestones: Milestone[]; createdAt: number }
  const [mode, setMode] = useState<'landing' | 'teacher' | 'student' | 'activity'>('landing')
  const [role, setRole] = useState<'teacher' | 'student' | null>(null)
  const [rooms, setRooms] = useState<Record<string, Room>>({})
  const [currentRoomId, setCurrentRoomId] = useState<string | null>(null)
  const [currentMilestoneIndex, setCurrentMilestoneIndex] = useState<number>(0)
  const [teacherDraft, setTeacherDraft] = useState<Array<{ name: string; description: string; url: string }>>([
    { name: '', description: '', url: '' }
  ])
  const [roomInput, setRoomInput] = useState('')

  const currentRoom: Room | undefined = currentRoomId ? rooms[currentRoomId] : undefined
  const currentMilestone: Milestone | undefined = currentRoom ? currentRoom.milestones[currentMilestoneIndex] : undefined
  const currentMilestoneRef = useRef<Milestone | undefined>(undefined)
  useEffect(() => { currentMilestoneRef.current = currentMilestone }, [currentMilestone])

  // appendMessage moved earlier

  const getSupportedMimeType = (): string | undefined => {
    const candidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm'
    ]
    for (const t of candidates) {
      try { if ((window as any).MediaRecorder && MediaRecorder.isTypeSupported(t)) return t } catch {}
    }
    return undefined
  }

  const startRecording = useCallback((stream: MediaStream, sessionTimesliceMs = 2000) => {
    recordedChunksRef.current = []
    try {
      const mimeType = getSupportedMimeType() || 'video/webm;codecs=vp9'
      const mr = new MediaRecorder(stream, { mimeType })
      mediaRecorderRef.current = mr
      mr.ondataavailable = (e: BlobEvent) => { if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data) }
      mr.onstart = () => setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'meta', text: `📼 Session recording started` }])
      mr.onstop  = () => setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'meta', text: `📼 Session recording stopped` }])
      mr.start(sessionTimesliceMs)
    } catch (e) {
      console.error('Failed to start session MediaRecorder', e)
    }
  }, [setMessages])

  // duplicate finalizeRecordingAndUpload removed

  const addDraftRow = useCallback(() => {
    setTeacherDraft(d => (d.length >= 4 ? d : [...d, { name: '', description: '', url: '' }]))
  }, [])

  const updateDraftRow = useCallback((idx: number, key: 'name' | 'description' | 'url', value: string) => {
    setTeacherDraft(d => d.map((row, i) => (i === idx ? { ...row, [key]: value } : row)))
  }, [])

  const removeDraftRow = useCallback((idx: number) => {
    setTeacherDraft(d => d.filter((_, i) => i !== idx))
  }, [])

  /*
  useEffect(() => {
    const initializeDirectory = async () => {
      if (!('showDirectoryPicker' in window)) {
        console.log('File System Access API not supported')
        return
      }
      try {
        const stored = localStorage.getItem('realtimeImagesDirectoryHandle')
        if (stored) {
          console.log('Please select the directory: /Users/rafayethabib/Desktop/Liberate-Labs/studybuds-realtime/realtime-gemini/client/realtime_images')
        }
      } catch {
        console.log('No previous directory access granted')
      }
    }
    void initializeDirectory()
  }, [])
  */

  

  const createRoom = useCallback(() => {
    const filtered = teacherDraft
      .map(t => ({ ...t, name: t.name.trim(), description: t.description.trim(), url: t.url.trim() }))
      .filter(t => t.name && t.url)
      .slice(0, 4)
    if (filtered.length === 0) return
    const roomId = Math.random().toString(36).slice(2, 8).toUpperCase()
    const milestones: Milestone[] = filtered.map((t, i) => ({ id: `${i}`, name: t.name, description: t.description, url: t.url, completed: false }))
    const room: Room = { id: roomId, milestones, createdAt: Date.now() }
    setRooms(prev => ({ ...prev, [roomId]: room }))
    setCurrentRoomId(roomId)
    setCurrentMilestoneIndex(0)
    maxMilestoneNumberRef.current = 1
  }, [teacherDraft])

  const joinRoom = useCallback((id: string) => {
    if (!id) return
    setCurrentRoomId(id.toUpperCase())
    setCurrentMilestoneIndex(0)
    maxMilestoneNumberRef.current = 1
  }, [])

  const appendMessage = useCallback((m: Message) => {
    setMessages(prev => [...prev, m])
  }, [])

  const finalizeRecordingAndUpload = useCallback(async (reason?: string) => {
    if (uploadInProgressRef.current) return
    const mr = mediaRecorderRef.current
    const performUpload = async () => {
      uploadInProgressRef.current = true
      try {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' })
        if (!blob || blob.size === 0) {
          console.warn('No recording data to upload')
          return
        }
        const form = new FormData()
        const filename = `session-${Date.now()}.webm`
        form.append('video_file', blob, filename)
        const res = await fetch(`${SERVER_BASE}/api/report`, { method: 'POST', body: form })
        if (!res.ok) throw new Error(`Upload failed: ${res.status}`)
        const responseData = await res.json()
        // Handle both old text format and new JSON format for backward compatibility
        let reportText: string
        let usageInfo: string | null = null
        
        if (typeof responseData === 'object' && responseData.response) {
          // New JSON format with response and usages
          reportText = responseData.response
          if (responseData.usages) {
            const usage = responseData.usages
            usageInfo = `Report generation usage — prompt: ${usage.prompt_token_count ?? '-'}, response: ${usage.response_token_count ?? '-'}, total: ${usage.total_token_count ?? '-'}`
          }
        } else {
          // Fallback to old text format
          reportText = typeof responseData === 'string' ? responseData : JSON.stringify(responseData)
        }
        
        // Convert literal \n characters to actual newlines for proper markdown rendering
        const processedMarkdown = reportText.replace(/\\n/g, '\n')
        setReportMarkdown(processedMarkdown)
        appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '📄 Session report generated.' })
        if (usageInfo) {
          appendMessage({ id: crypto.randomUUID(), role: 'meta', text: usageInfo })
        }
      } catch (err) {
        console.error('Failed to upload/generate report', err)
        appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '⚠️ Failed to generate session report.' })
      } finally {
        mediaRecorderRef.current = null
        recordedChunksRef.current = []
        uploadInProgressRef.current = false
      }
    }

    if (mr && mr.state !== 'inactive') {
      return new Promise<void>((resolve) => {
        try {
          mr.onstop = () => { void performUpload().then(() => resolve()) }
          mr.stop()
        } catch {
          void performUpload().then(() => resolve())
        }
      })
    } else {
      await performUpload()
    }
  }, [appendMessage])

  const applyProgressFromNumber = useCallback((milestoneNumber: number) => {
    if (!currentRoom) return
    const total = currentRoom.milestones.length
    const promoted = Math.max(maxMilestoneNumberRef.current, milestoneNumber)
    maxMilestoneNumberRef.current = promoted
    const completedCount = Math.max(0, Math.min(total, promoted - 1))
    setRooms(prev => {
      const room = prev[currentRoom.id]
      if (!room) return prev
      const nextMilestones = room.milestones.map((m, i) => ({ ...m, completed: i < completedCount }))
      return { ...prev, [room.id]: { ...room, milestones: nextMilestones } }
    })
    if (completedCount <= total - 1) {
      setCurrentMilestoneIndex(completedCount)
    }
    if (completedCount === total) {
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '✅ All milestones completed. Disconnecting…' })
      try { sessionRef.current?.close() } catch {}
      sessionRef.current = null
      setConnected(false)
      try { mediaStreamRef.current?.getTracks().forEach(t => t.stop()) } catch {}
      mediaStreamRef.current = null
      if (cycleIntervalRef.current) { window.clearInterval(cycleIntervalRef.current); cycleIntervalRef.current = null }
      setSharing(false)
      // finalizeRecordingAndUpload is declared later; defer upload via microtask to avoid use-before-declare
      Promise.resolve().then(() => { void finalizeRecordingAndUpload('all-milestones-complete') })
    }
  }, [appendMessage, currentRoom])

  const advanceMilestoneIfNeeded = useCallback((milestoneComplete: unknown) => {
    if (!currentRoom) return
    const idx = currentMilestoneIndex
    let completed = false
    if (typeof milestoneComplete === 'boolean') {
      completed = milestoneComplete
    } else if (typeof milestoneComplete === 'number') {
      completed = milestoneComplete === idx || milestoneComplete === 1
    }
    if (!completed) return
    setRooms(prev => {
      const room = prev[currentRoom.id]
      if (!room) return prev
      const nextMilestones = room.milestones.map((m, i) => (i === idx ? { ...m, completed: true } : m))
      return { ...prev, [room.id]: { ...room, milestones: nextMilestones } }
    })
    if (idx < currentRoom.milestones.length - 1) {
      setCurrentMilestoneIndex(idx + 1)
      maxMilestoneNumberRef.current = Math.max(maxMilestoneNumberRef.current, idx + 2)
    } else {
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '✅ All milestones completed. Disconnecting…' })
      try { sessionRef.current?.close() } catch {}
      sessionRef.current = null
      setConnected(false)
      try { mediaStreamRef.current?.getTracks().forEach(t => t.stop()) } catch {}
      mediaStreamRef.current = null
      if (cycleIntervalRef.current) { window.clearInterval(cycleIntervalRef.current); cycleIntervalRef.current = null }
      setSharing(false)
      Promise.resolve().then(() => { void finalizeRecordingAndUpload('all-milestones-complete') })
    }
    appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎉 Milestone "${currentRoom.milestones[idx].name}" completed! ${idx < currentRoom.milestones.length - 1 ? 'Moving to next milestone...' : 'All milestones completed!'}` })
  }, [appendMessage, currentMilestoneIndex, currentRoom])

  const disconnect = useCallback(() => {
    try { sessionRef.current?.close() } catch {}
    sessionRef.current = null
    setConnected(false)
    try { mediaStreamRef.current?.getTracks().forEach(t => t.stop()) } catch {}
    mediaStreamRef.current = null
    if (cycleIntervalRef.current) { window.clearInterval(cycleIntervalRef.current); cycleIntervalRef.current = null }
    setSharing(false)
    Promise.resolve().then(() => { void finalizeRecordingAndUpload('disconnect') })
  }, [finalizeRecordingAndUpload])

  const connect = useCallback(async () => {
    if (connecting) return
    setConnecting(true)
    try {
      const details = currentRoom ? currentRoom.milestones.map((m, i) => ({ milestone_number: i + 1, milestone_name: m.name, milestone_description: m.description, milestone_url: m.url })) : []
      const res = await fetch(`${SERVER_BASE}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details) })
      if (!res.ok) throw new Error('Failed to fetch token')
      const data = await res.json() as { token: string }
      const ai = new GoogleGenAI({ apiKey: data.token, httpOptions: { apiVersion: 'v1alpha' } })
      const session = await ai.live.connect({
        model: MODEL,
        config: { responseModalities: [Modality.TEXT] },
        callbacks: {
          onopen: () => { setConnected(true); setConnecting(false); console.log('Connected to Gemini') },
          onmessage: (msg: LiveServerMessage) => {
            console.log('Live message from Gemini:', msg)
            const parts = (msg.serverContent?.modelTurn?.parts ?? []) as Array<any>
            for (const p of parts) { if (p && typeof p.text === 'string') pendingModelTextRef.current += p.text }
            if (msg.serverContent?.turnComplete) {
              let currentMs: number | null = null
              let currentAvg: number | null = null
              if (requestStartRef.current) {
                currentMs = Date.now() - requestStartRef.current
                setLastResponseMs(currentMs)
                responseTimesRef.current.push(currentMs)
                currentAvg = Math.round(responseTimesRef.current.reduce((a,b)=>a+b,0) / responseTimesRef.current.length)
                setAvgResponseMs(currentAvg)
                requestStartRef.current = null
              }
              const completedText = pendingModelTextRef.current.trim()
              if (completedText.length) {
                type Parsed = { insight?: string; current_milestone_number?: number; status?: string; status_breakdown?: string; help_type?: string }
                let parsed: Parsed | null = null
                let jsonStr = completedText
                const start = completedText.indexOf('{')
                const end = completedText.lastIndexOf('}')
                if (start !== -1 && end !== -1 && end > start) { jsonStr = completedText.slice(start, end + 1) }
                try {
                  const obj = JSON.parse(jsonStr) as any
                  parsed = { 
                    insight: typeof obj?.insight === 'string' ? obj.insight : undefined, 
                    current_milestone_number: typeof obj?.current_milestone_number === 'number' ? obj.current_milestone_number : undefined,
                    status: typeof obj?.status === 'string' ? obj.status : undefined,
                    status_breakdown: typeof obj?.status_breakdown === 'string' ? obj.status_breakdown : undefined,
                    help_type: typeof obj?.help_type === 'string' ? obj.help_type : undefined
                  }
                } catch {}
                const insight = parsed?.insight ?? completedText
                appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Insight → ${insight}` })
                if (typeof parsed?.current_milestone_number === 'number') {
                  appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Current Milestone Number → ${parsed.current_milestone_number}` })
                  applyProgressFromNumber(parsed.current_milestone_number)
                } else {
                  appendMessage({ id: crypto.randomUUID(), role: 'model', text: 'Current Milestone Number → Unknown' })
                }
                if (parsed?.status) {
                  appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Status → ${parsed.status}` })
                } else {
                  appendMessage({ id: crypto.randomUUID(), role: 'model', text: 'Status → Unknown' })
                }
                if (parsed?.status_breakdown) {
                  appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Status Breakdown → ${parsed.status_breakdown}` })
                }
                if (parsed?.help_type) {
                  appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Help Type → ${parsed.help_type}` })
                }
                const usage = (msg as any).usageMetadata
                if (usage) {
                  const rt = currentMs != null ? `${currentMs}ms` : '–'
                  const avg = currentAvg != null ? `${currentAvg}ms` : '–'
                  appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `usage — prompt: ${usage.promptTokenCount ?? '-'}, response: ${usage.responseTokenCount ?? '-'}, total: ${usage.totalTokenCount ?? '-'} · response: ${rt}, avg: ${avg}` })
                }
              }
              pendingModelTextRef.current = ''
            }
          },
          onclose: () => { setConnected(false); console.log('Disconnected from Gemini'); },
          onerror: () => { setConnected(false); setConnecting(false); console.error('Error connecting to Gemini') },
        }
      })
      sessionRef.current = session
    } catch (e) {
      console.error(e)
      disconnect()
    } finally {}
  }, [applyProgressFromNumber, connecting, currentRoom, disconnect])

  const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const s = reader.result as string
      resolve(s.slice(s.indexOf(',') + 1))
    }
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })

  const sendVideoChunk = useCallback(async (blob: Blob, seconds: number) => {
    try {
      if (sendingInFlightRef.current) return
      sendingInFlightRef.current = true
      const base64 = await blobToBase64(blob)
      const t = (blob.type || '').toLowerCase()
      const base = t.split(';')[0]
      const liveMime = (base === 'video/webm' || base === 'video/mp4')
        ? base
        : ((window as any).MediaRecorder && MediaRecorder.isTypeSupported('video/webm')) ? 'video/webm' : 'video/mp4'
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎞️ Sending ${seconds}s video chunk (${(blob.size/1024/1024).toFixed(2)} MB)` })
      requestStartRef.current = Date.now()
      sessionRef.current?.sendRealtimeInput({ video: { data: base64, mimeType: liveMime } })
      setTotalVideos(t => t + 1)
      setVideosThisCycle(v => v + 1)
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎞️ Sent ${seconds}s video chunk to AI` })
      const m = currentMilestoneRef.current
      const prompt = m 
        ? `Analyze this ${seconds}-second video of the student working on milestone "${m.name}" at ${m.url}.

Current Milestone Details:
- Milestone Name: ${m.name}
- Milestone Activity URL: ${m.url}
${m.description ? `- Description: ${m.description}` : ''}

Return ONLY a JSON object with exactly these keys and nothing else:
{"insight": "brief 30-40 word description", "current_milestone_number": <number>, "status": "on_track|off_track", "status_breakdown": "productively_going|unproductively_going" (optional, only if status is on_track), "help_type": "randomly_clicking|persistently_wrong|stuck" (optional, only if status_breakdown is unproductively_going)}`
        : `Analyze this ${seconds}-second video.
Return ONLY a JSON object with exactly these keys and nothing else:
{"insight": "brief 30-40 word description", "current_milestone_number": 1, "status": "on_track|off_track", "status_breakdown": "productively_going|unproductively_going" (optional, only if status is on_track), "help_type": "randomly_clicking|persistently_wrong|stuck" (optional, only if status_breakdown is unproductively_going)}`
      sessionRef.current?.sendRealtimeInput({ text: prompt })
      setCycleCount(c => c + 1)
      setLastCycleTime(new Date().toLocaleTimeString())
    } catch (e) {
      console.error('Failed to send video chunk', e)
    }
  }, [appendMessage])

  const startChunking = useCallback((stream: MediaStream, seconds: number) => {
    try { chunkRecorderRef.current?.stop() } catch {}
    chunkRecorderRef.current = null
    const mimeType = getSupportedMimeType() || 'video/webm'
    chunkMimeRef.current = 'video/webm'
    const rec = new MediaRecorder(stream, { mimeType })
    chunkRecorderRef.current = rec
    setVideosThisCycle(0)
    rec.ondataavailable = (e: BlobEvent) => {
      if (!e.data || e.data.size === 0) return
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `⏱️ Cycle tick at ${ts}` })
      void sendVideoChunk(e.data, seconds)
    }
    rec.onstart = () => { appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎥 Started continuous recording (${seconds}s chunks)` }) }
    rec.onstop = () => { appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🛑 Stopped continuous recording` }) }
    rec.start(seconds * 1000)
  }, [appendMessage, getSupportedMimeType, sendVideoChunk])

  

  // removed duplicate getSupportedMimeType

  // removed duplicate startRecording and finalizeRecordingAndUpload

  

  const startShare = useCallback(async () => {
    if (!connected || sharing) return
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false })
      mediaStreamRef.current = stream
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}) }
      setSharing(true)
      // 1) Full-session recorder for report (2s timeslice to keep memory low)
      startRecording(stream)
      // 2) Chunking recorder for realtime
      startChunking(stream, frameInterval)
    } catch (e) { console.error('Failed to start screen share', e); setSharing(false) }
  }, [connected, frameInterval, sharing, startChunking, startRecording])

  function stopRecorder(rec: MediaRecorder | null): Promise<void> {
    return new Promise((resolve) => {
      if (!rec) return resolve()
      if (rec.state === 'inactive') return resolve()
      rec.onstop = () => resolve()
      try { rec.stop() } catch { resolve() }
    })
  }

  const stopShare = useCallback(async () => {
    await stopRecorder(chunkRecorderRef.current)
    chunkRecorderRef.current = null
    await stopRecorder(mediaRecorderRef.current)
    try { mediaStreamRef.current?.getTracks().forEach(t => t.stop()) } catch {}
    mediaStreamRef.current = null
    if (cycleIntervalRef.current) { window.clearTimeout(cycleIntervalRef.current); cycleIntervalRef.current = null }
    setSharing(false)
    if (recordedChunksRef.current.length > 0) {
      await finalizeRecordingAndUpload('manual-stop')
    } else {
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: 'ℹ️ Skipping report upload (no session recording).' })
    }
  }, [finalizeRecordingAndUpload, appendMessage])

  const restartSession = useCallback(async () => { disconnect(); setMessages([]); await connect() }, [connect, disconnect])

  useEffect(() => () => disconnect(), [disconnect])

  if (mode === 'landing') {
    return (
      <div style={{ maxWidth: 600, margin: '0 auto', padding: 32, fontFamily: 'Inter, system-ui, Arial, sans-serif', textAlign: 'center' }}>
        <h1 style={{ fontSize: 48, margin: '0 0 16px', background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>🤖 Browser Buddy</h1>
        <p style={{ fontSize: 18, color: '#666', marginBottom: 48 }}>AI-powered learning assistant that watches your screen and guides you through activities</p>
        <div style={{ display: 'flex', gap: 24, justifyContent: 'center' }}>
          <button onClick={() => { setRole('teacher'); setMode('teacher') }} style={{ padding: '16px 32px', fontSize: 18, border: 'none', borderRadius: 12, background: '#4CAF50', color: 'white', cursor: 'pointer' }}>👩‍🏫 I'm a Teacher</button>
          <button onClick={() => { setRole('student'); setMode('student') }} style={{ padding: '16px 32px', fontSize: 18, border: 'none', borderRadius: 12, background: '#2196F3', color: 'white', cursor: 'pointer' }}>🎓 I'm a Student</button>
        </div>
      </div>
    )
  }

  if (mode === 'teacher') {
    return (
      <div style={{ maxWidth: 800, margin: '0 auto', padding: 24, fontFamily: 'Inter, system-ui, Arial, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 24 }}>
          <button onClick={() => setMode('landing')} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer' }}>←</button>
          <h2 style={{ margin: '0 0 0 16px' }}>Create Learning Activity</h2>
        </div>
        <div style={{ marginBottom: 24 }}>
          <h3>Define Milestones (up to 4)</h3>
          {teacherDraft.map((row, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center' }}>
              <input placeholder="Milestone name" value={row.name} onChange={e => updateDraftRow(idx, 'name', e.target.value)} style={{ flex: 1, padding: 8, border: '1px solid #ddd', borderRadius: 4 }} />
              <input placeholder="Description (optional)" value={row.description} onChange={e => updateDraftRow(idx, 'description', e.target.value)} style={{ flex: 1, padding: 8, border: '1px solid #ddd', borderRadius: 4 }} />
              <input placeholder="URL" value={row.url} onChange={e => updateDraftRow(idx, 'url', e.target.value)} style={{ flex: 1, padding: 8, border: '1px solid #ddd', borderRadius: 4 }} />
              {teacherDraft.length > 1 && (<button onClick={() => removeDraftRow(idx)} style={{ padding: 8, background: '#f44336', color: 'white', border: 'none', borderRadius: 4 }}>×</button>)}
            </div>
          ))}
          <button onClick={addDraftRow} disabled={teacherDraft.length >= 4} style={{ padding: '8px 16px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: 4 }}>+ Add Milestone</button>
        </div>
        <button onClick={createRoom} style={{ padding: '12px 24px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 8, fontSize: 16 }}>Create Room</button>
        {currentRoomId && (
          <div style={{ marginTop: 24, padding: 16, background: '#e8f5e8', borderRadius: 8 }}>
            <h3>Room Created!</h3>
            <p><strong>Room ID:</strong> {currentRoomId}</p>
            <p>Share this ID with students to join the activity.</p>
          </div>
        )}
      </div>
    )
  }

  if (mode === 'student') {
    return (
      <div style={{ maxWidth: 600, margin: '0 auto', padding: 24, fontFamily: 'Inter, system-ui, Arial, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 24 }}>
          <button onClick={() => setMode('landing')} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer' }}>←</button>
          <h2 style={{ margin: '0 0 0 16px' }}>Join Activity</h2>
        </div>
        {!currentRoomId ? (
          <div>
            <div style={{ marginBottom: 16 }}>
              <input placeholder="Enter Room ID" value={roomInput} onChange={e => setRoomInput(e.target.value.toUpperCase())} style={{ padding: 12, fontSize: 16, border: '1px solid #ddd', borderRadius: 8, marginRight: 8, width: 200 }} />
              <button onClick={() => joinRoom(roomInput)} disabled={!roomInput.trim()} style={{ padding: '12px 24px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 8 }}>Join Room</button>
            </div>
            {roomInput && !rooms[roomInput] && (<p style={{ color: '#f44336' }}>Room not found. Check the ID and try again.</p>)}
          </div>
        ) : (
          <div>
            <h3>Room: {currentRoomId}</h3>
            <p>Ready to start your learning activity!</p>
            <button onClick={() => setMode('activity')} style={{ padding: '12px 24px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: 8, fontSize: 16 }}>Start Activity</button>
          </div>
        )}
      </div>
    )
  }

  if (mode === 'activity') {
    return (
      <div style={{ maxWidth: 1400, margin: '0 auto', padding: 16, fontFamily: 'Inter, system-ui, Arial, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 16 }}>
          <button onClick={() => setMode('student')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
          <h2 style={{ margin: '0 0 0 16px' }}>Activity: {currentRoomId}</h2>
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
          <button onClick={connect} disabled={connected || connecting}>{connecting ? 'Connecting…' : connected ? 'Connected' : 'Connect to AI'}</button>
          <button onClick={startShare} disabled={!connected || sharing}>Start Screen Share</button>
          <button onClick={stopShare} disabled={!sharing}>Stop Share</button>
          <button onClick={disconnect} disabled={!connected}>Disconnect</button>
          {/* Removed image saving controls for video chunk workflow */}
          <select 
            value={frameInterval} 
            onChange={e => setFrameInterval(Number(e.target.value))} 
            disabled={sharing}
            style={{ padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4 }}
          >
            <option value={3}>3s interval</option>
            <option value={5}>5s interval</option>
            <option value={10}>10s interval</option>
            <option value={15}>15s interval</option>
            <option value={30}>30s interval</option>
            <option value={60}>60s interval</option>
          </select>
          <span style={{ alignSelf: 'center', color: '#666', fontSize: 12 }}>AI: {connected ? 'connected' : 'disconnected'} · Share: {sharing ? 'active' : 'inactive'} · Cycles: {cycleCount}</span>
        </div>
        <div style={{ display: 'flex', gap: 16, height: '70vh' }}>
          <div style={{ flex: '0 0 350px', display: 'flex', flexDirection: 'column' }}>
            {currentRoom && (
              <div style={{ padding: 16, background: '#f5f5f5', borderRadius: 8, height: '100%', overflow: 'auto' }}>
                <h3 style={{ margin: '0 0 16px' }}>Milestone Progress</h3>
                <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
                  {currentRoom.milestones.map((m, idx) => (
                    <div key={m.id} style={{ flex: 1, height: 8, background: m.completed ? '#4CAF50' : '#ddd', borderRadius: 4 }} />
                  ))}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {currentRoom.milestones.map((m, idx) => (
                    <div key={m.id} style={{ padding: 12, background: m.completed ? '#e8f5e8' : idx === currentMilestoneIndex ? '#e3f2fd' : 'white', border: `2px solid ${m.completed ? '#4CAF50' : idx === currentMilestoneIndex ? '#2196F3' : '#ddd'}`, borderRadius: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                        <span style={{ fontSize: 16, marginRight: 8 }}>{m.completed ? '✅' : idx === currentMilestoneIndex ? '🔵' : '⚪'}</span>
                        <strong>{m.name}</strong>
                      </div>
                      {m.description && <p style={{ margin: '4px 0', fontSize: 14, color: '#666' }}>{m.description}</p>}
                      <p style={{ margin: '4px 0', fontSize: 12, color: '#888' }}><a href={m.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>🔗 {m.url}</a></p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <h3 style={{ margin: '0 0 12px' }}>AI Monitoring</h3>
            <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12, background: '#fafafa', flex: 1, overflow: 'auto' }}>
              {messages.length === 0 && (<div style={{ color: '#888', textAlign: 'center', padding: 20 }}>Connect to AI and start screen sharing to begin monitoring your activity.</div>)}
              {messages.map(m => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 8 }}>
                  <div style={{ background: m.role === 'meta' ? (m.text.includes('🎉') ? '#d4edda' : '#fff3cd') : '#e8f4fd', color: '#111', padding: '8px 12px', borderRadius: 8, maxWidth: '90%', fontSize: m.role === 'meta' ? 12 : 14, border: m.text.includes('🎉') ? '1px solid #4CAF50' : 'none' }}>{m.text}</div>
                </div>
              ))}
            </div>
            {reportMarkdown && (
              <div style={{ marginTop: 16 }}>
                <h3 style={{ margin: '0 0 8px' }}>Session Report</h3>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <button onClick={() => {
                    if (!reportMarkdown) return
                    const blob = new Blob([reportMarkdown], { type: 'text/markdown;charset=utf-8' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `session-report-${Date.now()}.md`
                    a.click()
                    URL.revokeObjectURL(url)
                  }} style={{ padding: '6px 12px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 4, fontSize: 12, cursor: 'pointer' }}>Download .md</button>
                </div>
                <div style={{ 
                  border: '1px solid #ddd', 
                  borderRadius: 8, 
                  padding: 16, 
                  background: '#fff', 
                  maxHeight: 300, 
                  overflow: 'auto',
                  fontSize: 14,
                  lineHeight: 1.5
                }}>
                  <ReactMarkdown
                    remarkPlugins={[remarkBreaks]}
                    components={{
                      h1: ({children}) => <h1 style={{fontSize: 20, marginBottom: 12, color: '#333'}}>{children}</h1>,
                      h2: ({children}) => <h2 style={{fontSize: 18, marginBottom: 10, color: '#444'}}>{children}</h2>,
                      h3: ({children}) => <h3 style={{fontSize: 16, marginBottom: 8, color: '#555'}}>{children}</h3>,
                      p: ({children}) => <p style={{marginBottom: 12, color: '#666'}}>{children}</p>,
                      ul: ({children}) => <ul style={{marginBottom: 12, paddingLeft: 20}}>{children}</ul>,
                      ol: ({children}) => <ol style={{marginBottom: 12, paddingLeft: 20}}>{children}</ol>,
                      li: ({children}) => <li style={{marginBottom: 4, color: '#666'}}>{children}</li>,
                      strong: ({children}) => <strong style={{color: '#333'}}>{children}</strong>,
                      em: ({children}) => <em style={{color: '#555'}}>{children}</em>,
                      code: ({children}) => <code style={{backgroundColor: '#f5f5f5', padding: '2px 4px', borderRadius: 3, fontSize: 13, fontFamily: 'monospace'}}>{children}</code>,
                      pre: ({children}) => <pre style={{backgroundColor: '#f5f5f5', padding: 12, borderRadius: 6, overflow: 'auto', fontSize: 13}}>{children}</pre>,
                      br: () => <br />
                    }}
                  >
                    {reportMarkdown}
                  </ReactMarkdown>
                </div>
              </div>
            )}
          </div>
        </div>
        <div style={{ height: 0, overflow: 'hidden' }}>
          <video ref={videoRef} playsInline muted style={{ width: 0, height: 0 }} />
          <canvas ref={canvasRef} style={{ width: 0, height: 0 }} />
        </div>
      </div>
    )
  }

  return null
}


