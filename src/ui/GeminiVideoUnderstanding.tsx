import { useCallback, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'

type Message = {
  id: string
  role: 'user' | 'model' | 'meta'
  text: string
}

const SERVER_BASE = import.meta.env.VITE_SERVER_BASE ?? 'http://localhost:8000'

// Removed LiveSession/WebSocket usage

export function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [cycleCount, setCycleCount] = useState(0)
  const [videosThisCycle, setVideosThisCycle] = useState(0)
  const [totalVideos, setTotalVideos] = useState(0)
  const [lastCycleTime, setLastCycleTime] = useState<string>('–')
  const [lastResponseMs, setLastResponseMs] = useState<number | null>(null)
  const [avgResponseMs, setAvgResponseMs] = useState<number | null>(null)
  const [frameInterval, setFrameInterval] = useState<number>(60)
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
  const [activeTab, setActiveTab] = useState<'monitoring' | 'report'>('monitoring')
  // const [directoryHandle, setDirectoryHandle] = useState<FileSystemDirectoryHandle | null>(null)
  const [recordingStartTime, setRecordingStartTime] = useState<number | null>(null)
  const chunkStartTimeRef = useRef<number | null>(null)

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
    //   'video/webm;codecs=vp8,opus',
    //   'video/webm;codecs=vp9,opus',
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
      const mimeType = getSupportedMimeType() || 'video/webm;'
      const mr = new MediaRecorder(stream, { mimeType })
      mediaRecorderRef.current = mr
      mr.ondataavailable = (e: BlobEvent) => { 
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data)
        //   console.log(`Session recording chunk: ${e.data.size} bytes, total chunks: ${recordedChunksRef.current.length}`)
        }
      }
      // mr.onstart = () => setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'meta', text: `📼 Session recording started` }])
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

  const createFixedMilestoneRoom = useCallback((milestoneCount: 1 | 2 | 3) => {
    const predefinedMilestones = [
      { name: 'Mix And Match', description: '', url: 'https://www.zearn.org/basic_fluencies/1086' },
      { name: 'Tiling the Plane', description: '', url: 'https://www.zearn.org/towers/1707' },
      { name: 'Finding Area by Decomposing and Rearranging', description: '', url: 'https://www.zearn.org/set_fluencies/1083' }
    ]
    const selectedMilestones = predefinedMilestones.slice(0, milestoneCount)
    const roomId = `FIXED-${milestoneCount}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`
    const milestones: Milestone[] = selectedMilestones.map((m, i) => ({
      id: `${i}`,
      name: m.name,
      description: m.description,
      url: m.url,
      completed: false
    }))
    const room: Room = { id: roomId, milestones, createdAt: Date.now() }
    setRooms(prev => ({ ...prev, [roomId]: room }))
    setCurrentRoomId(roomId)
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
        // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '📄 Session report generated.' })
        // if (usageInfo) {
        //   appendMessage({ id: crypto.randomUUID(), role: 'meta', text: usageInfo })
        // }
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

  function stopRecorder(rec: MediaRecorder | null): Promise<void> {
    return new Promise((resolve) => {
      if (!rec) return resolve()
      if (rec.state === 'inactive') return resolve()
      rec.onstop = () => resolve()
      try { rec.stop() } catch { resolve() }
    })
  }

  const stopShare = useCallback(async () => {
    // Stop chunk recording timer
    if (chunkTimerRef.current) {
      window.clearInterval(chunkTimerRef.current)
      chunkTimerRef.current = null
    }
    
    // Stop current chunk recorder
    if (chunkRecorderRef.current && chunkRecorderRef.current.state !== 'inactive') {
      try {
        chunkRecorderRef.current.stop()
      } catch (e) {
        console.error('Error stopping chunk recorder:', e)
      }
    }
    chunkRecorderRef.current = null
    
    // Stop session recording
    await stopRecorder(mediaRecorderRef.current)
    
    // Stop media stream
    try { 
      mediaStreamRef.current?.getTracks().forEach(t => t.stop()) 
    } catch {}
    mediaStreamRef.current = null
    
    if (cycleIntervalRef.current) { 
      window.clearTimeout(cycleIntervalRef.current)
      cycleIntervalRef.current = null 
    }
    
    setSharing(false)
    setAnalyzing(false)
    
    if (recordedChunksRef.current.length > 0) {
      await finalizeRecordingAndUpload('manual-stop')
    } else {
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: 'ℹ️ Skipping report upload (no session recording).' })
    }
  }, [finalizeRecordingAndUpload, appendMessage])

  // duplicate removed below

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
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '✅ All milestones completed. Stopping analysis…' })
      try { void stopShare() } catch {}
    }
  }, [appendMessage, currentRoom, stopShare])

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
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '✅ All milestones completed. Stopping analysis…' })
      try { void stopShare() } catch {}
    }
    appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎉 Milestone "${currentRoom.milestones[idx].name}" completed! ${idx < currentRoom.milestones.length - 1 ? 'Moving to next milestone...' : 'All milestones completed!'}` })
  }, [appendMessage, currentMilestoneIndex, currentRoom, stopShare])

  // Removed connect/disconnect and Live callbacks (switching to REST)

  // blobToBase64 helper removed (not needed for REST uploads)

  // const selectDirectory = useCallback(async () => {
  //   try {
  //     if (!('showDirectoryPicker' in window)) {
  //       appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '⚠️ File System Access API not supported in this browser' })
  //       return
  //     }
  //     const handle = await (window as any).showDirectoryPicker({ mode: 'readwrite', id: 'video-chunks' })
  //     setDirectoryHandle(handle)
  //     // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `📁 Selected directory: ${handle.name}` })
  //   } catch (e: any) {
  //     if (e?.name !== 'AbortError') {
  //       console.error('Failed to select directory', e)
  //       appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '⚠️ Failed to select directory' })
  //     }
  //   }
  // }, [appendMessage])

  const sendVideoChunk = useCallback(async (blob: Blob, seconds: number, retryCount = 0) => {
    const maxRetries = 3
    const retryDelay = Math.min(1000 * Math.pow(2, retryCount), 10000)
    
    try {
      if (sendingInFlightRef.current) {
        // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `⏸️ Skipping chunk - analysis still in progress` })
        console.log(`⏸️ Skipping chunk - analysis still in progress`)
        return
      }
      sendingInFlightRef.current = true
      
      const apiCallStartTime = Date.now()
      // Save chunk locally if directory selected
      // if (directoryHandle) {
      //   try {
      //     const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      //     const filenameLocal = `chunk-${timestamp}-${seconds}s.webm`
      //     const fileHandle = await (directoryHandle as any).getFileHandle(filenameLocal, { create: true })
      //     const writable = await fileHandle.createWritable()
      //     await writable.write(blob)
      //     await writable.close()
      //     // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `💾 Saved ${filenameLocal} (${(blob.size/1024/1024).toFixed(2)} MB)` })
      //   } catch (saveErr) {
      //     console.error('Failed to save video chunk', saveErr)
      //     appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '⚠️ Failed to save video chunk to local directory' })
      //   }
      // }

      // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎞️ Sending ${seconds}s video chunk (${(blob.size/1024/1024).toFixed(2)} MB)${retryCount > 0 ? ` - Retry ${retryCount}/${maxRetries}` : ''}` })
      // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🚀 API call initiated at ${new Date(apiCallStartTime).toLocaleTimeString()} - ${seconds}s chunk (${(blob.size/1024/1024).toFixed(2)} MB)` })
      requestStartRef.current = apiCallStartTime

      const form = new FormData()
      const filename = `chunk-${Date.now()}.webm`
      form.append('video_file', blob, filename)
      
      const m = currentMilestoneRef.current
      const prompt = m 
        ? `Analyze this ${seconds}-second video of the student working on milestone "${m.name}" at ${m.url}.

Current Milestone Details:
- Milestone Name: ${m.name}
- Milestone Activity URL: ${m.url}
${m.description ? `- Description: ${m.description}` : ''}

Return ONLY a JSON object with exactly these keys and nothing else:
{"insight": "40-50 word insight about what has happend in the video", "current_milestone_number": <number>, "status": "on_track|off_track", "status_breakdown": "productively_going|unproductively_going" (optional, only if status is on_track), "help_type": "randomly_clicking|persistently_wrong|stuck" (optional, only if status_breakdown is unproductively_going), "justification": "10-15 words justification for the help type" (optional, only if status_breakdown is unproductively_going)}`
        : `Analyze this ${seconds}-second video.
Return ONLY a JSON object with exactly these keys and nothing else:
{"insight": "40-50 word insight about what has happend in the video", "current_milestone_number": 1, "status": "on_track|off_track", "status_breakdown": "productively_going|unproductively_going" (optional, only if status is on_track), "help_type": "randomly_clicking|persistently_wrong|stuck" (optional, only if status_breakdown is unproductively_going), "justification": "10-15 words justification for the help type" (optional, only if status_breakdown is unproductively_going)}`

      form.append('prompt', prompt)
      // Build all milestones data to send to backend
      const allMilestonesData = currentRoom ? currentRoom.milestones.map((milestone, idx) => ({
        milestone_number: idx + 1,
        milestone_name: milestone.name,
        milestone_description: milestone.description,
        milestone_url: milestone.url
      })) : []
      form.append('all_milestones', JSON.stringify(allMilestonesData))

      // Replace the current API sending logic with this:
      const response = await fetch(`${SERVER_BASE}/api/analyze_chunk_video`, {
        method: 'POST',
        body: form
      })
      if (!response.ok) {
        throw new Error(`API call failed: ${response.status}`)
      }
      const data = await response.json()
      if ((data as any).response) {
        let parsed: any = null
        let cleanedText = String((data as any).response || '').trim()
        // Strip markdown code block fences if present
        cleanedText = cleanedText.replace(/```json\s*/gi, '').replace(/```\s*$/m, '')
        // Extract JSON object substring if extra text surrounds it
        let jsonStr = cleanedText
        const braceStart = cleanedText.indexOf('{')
        const braceEnd = cleanedText.lastIndexOf('}')
        if (braceStart !== -1 && braceEnd !== -1 && braceEnd > braceStart) {
          jsonStr = cleanedText.slice(braceStart, braceEnd + 1)
        }
        try {
          const obj = JSON.parse(jsonStr)
          parsed = { 
            insight: typeof obj?.insight === 'string' ? obj.insight : undefined, 
            current_milestone_number: typeof obj?.current_milestone_number === 'number' ? obj.current_milestone_number : undefined,
            status: typeof obj?.status === 'string' ? obj.status : undefined,
            status_breakdown: typeof obj?.status_breakdown === 'string' ? obj.status_breakdown : undefined,
            help_type: typeof obj?.help_type === 'string' ? obj.help_type : undefined,
            justification: typeof obj?.justification === 'string' ? obj.justification : undefined
          }
        } catch {}
        const insight = parsed?.insight ?? cleanedText
        appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Insight → ${insight}` })
        if (typeof parsed?.current_milestone_number === 'number') {
          // appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Current Milestone Number → ${parsed.current_milestone_number}` })
          applyProgressFromNumber(parsed.current_milestone_number)
        }
        if (parsed?.status) {
          appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Status → ${parsed.status}` })
        }
        if (parsed?.status_breakdown) {
          const statusText = parsed?.help_type 
            ? `Status Breakdown → ${parsed.status_breakdown} (${parsed.help_type})`
            : `Status Breakdown → ${parsed.status_breakdown}`
          appendMessage({ id: crypto.randomUUID(), role: 'model', text: statusText })
        } else if (parsed?.help_type) {
          appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Help Type → ${parsed.help_type}` })
        }
        if (parsed?.justification) {
          appendMessage({ id: crypto.randomUUID(), role: 'model', text: `Justification → ${parsed.justification}` })
        }
        if ((data as any).usages) {
          const usage = (data as any).usages
          const currentMs = requestStartRef.current ? Date.now() - requestStartRef.current : null
          // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `usage — prompt: ${usage.prompt_token_count ?? '-'}, response: ${usage.candidates_token_count ?? '-'}, total: ${usage.total_token_count ?? '-'} · response: ${currentMs ? currentMs + 'ms' : '–'}` })
        }
      }

      // Update counters and timing
      setTotalVideos(t => t + 1)
      setVideosThisCycle(v => v + 1)
      setCycleCount(c => c + 1)
      setLastCycleTime(new Date().toLocaleTimeString())
      // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎞️ Analysis completed for ${seconds}s video chunk` })

    } catch (e) {
      console.error('Failed to send video chunk', e)
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `⚠️ Failed to analyze video chunk: ${e}` })
    } finally {
      sendingInFlightRef.current = false
    }
  }, [appendMessage, applyProgressFromNumber]) // , directoryHandle])

  const startChunking = useCallback((stream: MediaStream, seconds: number) => {
    // Stop any existing chunk recorder and timer
    try { 
      if (chunkRecorderRef.current && chunkRecorderRef.current.state !== 'inactive') {
        chunkRecorderRef.current.stop()
      }
    } catch {}
    chunkRecorderRef.current = null
    
    if (chunkTimerRef.current) {
      window.clearInterval(chunkTimerRef.current)
      chunkTimerRef.current = null
    }
    
    const mimeType = getSupportedMimeType() || 'video/webm'
    chunkMimeRef.current = 'video/webm'
    setVideosThisCycle(0)
    const startTime = Date.now()
    setRecordingStartTime(startTime)
    
    // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `🎥 Started continuous recording at ${new Date(startTime).toLocaleTimeString()} (${seconds}s chunks)` })
    
    // Function to record a single chunk using current refs
    const recordSingleChunk = () => {
      if (!mediaStreamRef.current) {
        console.log('No media stream, stopping chunk recording')
        return
      }
      try {
        const chunkStartTime = Date.now()
        chunkStartTimeRef.current = chunkStartTime
        const rec = new MediaRecorder(mediaStreamRef.current, { mimeType })
        chunkRecorderRef.current = rec
        let chunkData: Blob[] = []
        
        // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `📹 Recording chunk started at ${new Date(chunkStartTime).toLocaleTimeString()}` })
        
    rec.ondataavailable = (e: BlobEvent) => {
          if (e.data && e.data.size > 0) chunkData.push(e.data)
        }
        rec.onstop = () => {
          if (chunkData.length > 0) {
            const completeBlob = new Blob(chunkData, { type: mimeType })
            const chunkEndTime = Date.now()
            const chunkDuration = chunkStartTimeRef.current ? chunkEndTime - chunkStartTimeRef.current : 0
            // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: `📹 Chunk recorded (${chunkDuration}ms) - sending to API at ${new Date(chunkEndTime).toLocaleTimeString()}` })
            void sendVideoChunk(completeBlob, seconds)
          }
          chunkData = []
        }
        rec.onerror = (e) => {
          console.error('MediaRecorder error:', e)
          appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '⚠️ Recording error occurred' })
        }
        rec.start()
        setTimeout(() => {
          if (rec && rec.state === 'recording') {
            try { rec.stop() } catch (err) { console.error('Error stopping recorder:', err) }
          }
        }, seconds * 1000)
      } catch (e) {
        console.error('Failed to create chunk recorder:', e)
        appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '⚠️ Failed to start chunk recorder' })
      }
    }
    
    // Start immediately
    recordSingleChunk()
    // Then at an interval
    chunkTimerRef.current = window.setInterval(() => {
      recordSingleChunk()
    }, seconds * 1000)
  }, [appendMessage, getSupportedMimeType, sendVideoChunk])

  

  // removed duplicate getSupportedMimeType

  // removed duplicate startRecording and finalizeRecordingAndUpload

  

  const startShare = useCallback(async () => {
    if (sharing) return
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false })
      mediaStreamRef.current = stream
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}) }
      setSharing(true)
      setAnalyzing(true)
      // 1) Full-session recorder for report (2s timeslice to keep memory low)
      startRecording(stream)
      // 2) Chunking recorder for analysis
      startChunking(stream, frameInterval)
    } catch (e) { 
      console.error('Failed to start screen share', e)
      setSharing(false)
      setAnalyzing(false)
    }
  }, [frameInterval, sharing, startChunking, startRecording])


  const restartSession = useCallback(async () => { 
    await stopShare()
    // Clear messages and report
    setMessages([])
    setReportMarkdown(null)

    // Reset milestone progress if there's a current room
    if (currentRoom) {
      setRooms(prev => {
        const room = prev[currentRoom.id]
        if (!room) return prev
        const resetMilestones = room.milestones.map(m => ({ ...m, completed: false }))
        return { ...prev, [room.id]: { ...room, milestones: resetMilestones } }
      })
      setCurrentMilestoneIndex(0)
      maxMilestoneNumberRef.current = 1
    }

    // Reset counters and timing
    setCycleCount(0)
    setVideosThisCycle(0)
    setTotalVideos(0)
    setLastCycleTime('–')
    setLastResponseMs(null)
    setAvgResponseMs(null)
    responseTimesRef.current = []
    setRecordingStartTime(null)
  }, [stopShare, currentRoom])

  const startAnalysis = useCallback(async () => {
    setAnalyzing(true)
  }, [])

  const stopAnalysis = useCallback(async () => {
    await stopRecorder(chunkRecorderRef.current)
    chunkRecorderRef.current = null
    setAnalyzing(false)
  }, [])

  useEffect(() => {
    return () => {
    try { mediaStreamRef.current?.getTracks().forEach(t => t.stop()) } catch {}
      if (chunkTimerRef.current) { window.clearInterval(chunkTimerRef.current); chunkTimerRef.current = null }
    if (cycleIntervalRef.current) { window.clearTimeout(cycleIntervalRef.current); cycleIntervalRef.current = null }
    }
  }, [])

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
            <div style={{ borderTop: '1px solid #ddd', paddingTop: 24, marginBottom: 24 }}>
              <h3 style={{ marginBottom: 16 }}>Join Teacher's Room</h3>
            <div style={{ marginBottom: 16 }}>
              <input placeholder="Enter Room ID" value={roomInput} onChange={e => setRoomInput(e.target.value.toUpperCase())} style={{ padding: 12, fontSize: 16, border: '1px solid #ddd', borderRadius: 8, marginRight: 8, width: 200 }} />
              <button onClick={() => joinRoom(roomInput)} disabled={!roomInput.trim()} style={{ padding: '12px 24px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 8 }}>Join Room</button>
            </div>
            {roomInput && !rooms[roomInput] && (<p style={{ color: '#f44336' }}>Room not found. Check the ID and try again.</p>)}
            </div>

            {/* Fixed Milestone Options */}
            <div style={{ marginBottom: 32 }}>
              <h3 style={{ marginBottom: 16 }}>Quick Start Options</h3>
              <p style={{ marginBottom: 16, color: '#666', fontSize: 14 }}>Click these cards to create predefined rooms with learning milestones.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* 1 Milestone Card */}
                <div 
                  onClick={() => createFixedMilestoneRoom(1)}
                  style={{ 
                    border: '2px solid #4CAF50',
                    borderRadius: 12, 
                    padding: 16,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    backgroundColor: '#f8fff8'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
                    <img src="/milestone-1.png" alt="Milestone 1" style={{ width: 120, height: 120, borderRadius: 8, objectFit: 'cover' }} />
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <h4 style={{ margin: 0, color: '#4CAF50', fontSize: 18, fontWeight: 'bold' }}>1 Milestone Room</h4>
                    <p style={{ margin: '4px 0 0', color: '#666', fontSize: 14 }}>Mix And Match activity</p>
                  </div>
                </div>

                {/* 2 Milestone Card */}
                <div 
                  onClick={() => createFixedMilestoneRoom(2)}
                  style={{ 
                    border: '2px solid #2196F3',
                    borderRadius: 12, 
                    padding: 16,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    backgroundColor: '#f0f8ff'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginBottom: 16 }}>
                    <img src="/milestone-1.png" alt="Milestone 1" style={{ width: 120, height: 120, borderRadius: 8, objectFit: 'cover' }} />
                    <img src="/milestone-2.png" alt="Milestone 2" style={{ width: 120, height: 120, borderRadius: 8, objectFit: 'cover' }} />
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <h4 style={{ margin: 0, color: '#2196F3', fontSize: 18, fontWeight: 'bold' }}>2 Milestone Room</h4>
                    <p style={{ margin: '4px 0 0', color: '#666', fontSize: 14 }}>Mix And Match + Tiling the Plane</p>
                  </div>
                </div>

                {/* 3 Milestone Card */}
                <div 
                  onClick={() => createFixedMilestoneRoom(3)}
                  style={{ 
                    border: '2px solid #9C27B0',
                    borderRadius: 12, 
                    padding: 16,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    backgroundColor: '#faf0ff'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginBottom: 16 }}>
                    <img src="/milestone-1.png" alt="Milestone 1" style={{ width: 120, height: 120, borderRadius: 8, objectFit: 'cover' }} />
                    <img src="/milestone-2.png" alt="Milestone 2" style={{ width: 120, height: 120, borderRadius: 8, objectFit: 'cover' }} />
                    <img src="/milestone-3.png" alt="Milestone 3" style={{ width: 120, height: 120, borderRadius: 8, objectFit: 'cover' }} />
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <h4 style={{ margin: 0, color: '#9C27B0', fontSize: 18, fontWeight: 'bold' }}>3 Milestone Room</h4>
                    <p style={{ margin: '4px 0 0', color: '#666', fontSize: 14 }}>Mix And Match + Tiling the Plane + Finding Area</p>
                  </div>
                </div>

              </div>
            </div>
          </div>
        ) : (
          <div>
            <h3>Room: {currentRoomId}</h3>
            <p>Ready to start your learning activity!</p>
            <button onClick={() => setMode('activity')} style={{ padding: '12px 24px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: 8, fontSize: 16 }}>Start Activity</button>
            <div style={{ marginTop: 24, padding: 16, background: '#f5f5f5', borderRadius: 8, fontSize: 14, color: '#666' }}>
              <p style={{ margin: '0 0 8px' }}>To create a new fixed room please refresh the browser page.</p>
              <p style={{ margin: 0 }}>Or to create new milestones and room go to Teacher section.</p>
            </div>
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
          {/* <button onClick={selectDirectory}>
            {directoryHandle ? `📁 ${directoryHandle.name}` : '📁 Select Save Directory'}
          </button> */}
          <button onClick={startShare} disabled={sharing}>Start Screen Share & Analysis</button>
          <button onClick={stopShare} disabled={!sharing}>Stop Share & Analysis</button>
          <button onClick={restartSession}>Reset Session</button>
          {/* Removed image saving controls for video chunk workflow */}
          <select 
            value={frameInterval} 
            onChange={e => setFrameInterval(Number(e.target.value))} 
            disabled={sharing}
            style={{ padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4 }}
          >
            {/* <option value={3}>3s interval</option>
            <option value={5}>5s interval</option>
            <option value={10}>10s interval</option>
            <option value={15}>15s interval</option>
            <option value={30}>30s interval</option>
            <option value={45}>45s interval</option> */}
            <option value={60}>1 minute</option>
            <option value={120}>2 minutes</option>
            <option value={180}>3 minutes</option>
          </select>
          <span style={{ alignSelf: 'center', color: '#666', fontSize: 12 }}>Share: {sharing ? 'active' : 'inactive'} · Analysis: {analyzing ? 'running' : 'stopped'} · Cycles: {cycleCount}</span>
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
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ display: 'flex', borderBottom: '2px solid #e0e0e0', marginBottom: 16 }}>
              <button 
                onClick={() => setActiveTab('monitoring')}
                style={{ 
                  padding: '12px 24px', 
                  border: 'none', 
                  background: activeTab === 'monitoring' ? '#2196F3' : 'transparent',
                  color: activeTab === 'monitoring' ? 'white' : '#666',
                  borderRadius: '8px 8px 0 0',
                  cursor: 'pointer',
                  fontSize: 16,
                  fontWeight: 500
                }}
              >
                Live Monitoring
              </button>
              {reportMarkdown && (
                <button 
                  onClick={() => setActiveTab('report')}
                  style={{ 
                    padding: '12px 24px', 
                    border: 'none', 
                    background: activeTab === 'report' ? '#2196F3' : 'transparent',
                    color: activeTab === 'report' ? 'white' : '#666',
                    borderRadius: '8px 8px 0 0',
                    cursor: 'pointer',
                    fontSize: 16,
                    fontWeight: 500
                  }}
                >
                  Session Report
                </button>
              )}
            </div>
            <div style={{ flex: 1, overflow: 'auto', padding: '0 4px' }}>
              {activeTab === 'monitoring' && (
                <div style={{ 
                  border: '2px solid #e0e0e0', 
                  borderRadius: 12, 
                  background: '#fafafa',
                  minHeight: '630px'
                }}>
                  {messages.length === 0 && (<div style={{ color: '#888', textAlign: 'center', padding: 20 }}>Start screen sharing to begin monitoring your activity.</div>)}
                  <div style={{ 
                    padding: 20, 
                    maxHeight: '600px',
                    overflow: 'auto'
                  }}>
              {messages.map(m => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 8 }}>
                  <div style={{ background: m.role === 'meta' ? (m.text.includes('🎉') ? '#d4edda' : '#fff3cd') : '#e8f4fd', color: '#111', padding: '8px 12px', borderRadius: 8, maxWidth: '90%', fontSize: m.role === 'meta' ? 12 : 14, border: m.text.includes('🎉') ? '1px solid #4CAF50' : 'none' }}>{m.text}</div>
                </div>
              ))}
            </div>
                </div>
              )}
              {activeTab === 'report' && reportMarkdown && (
                <div>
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


