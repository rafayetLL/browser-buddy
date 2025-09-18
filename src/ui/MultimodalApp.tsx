import { useCallback, useEffect, useRef, useState } from 'react'

type Message = {
  id: string
  role: 'user' | 'model' | 'meta'
  text: string
}

type Milestone = { id: string; name: string; description: string; url: string; completed: boolean }
type Room = { id: string; milestones: Milestone[]; createdAt: number }

const SERVER_BASE = import.meta.env.VITE_SERVER_BASE ?? 'http://localhost:8000'

export function MultimodalApp() {
  const [messages, setMessages] = useState<Message[]>([])
  const [connected, setConnected] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [selectedModel, setSelectedModel] = useState<'gpt-4.1-nano' | 'gpt-4.1-mini' | 'o4-mini' | 'gemini-2.5-flash' | 'llama4-scout' | 'mistral-medium-2508' | 'pixtral-12b-2409'>('gpt-4.1-mini')
  const [includeMemory, setIncludeMemory] = useState(true)
  const [cycleCount, setCycleCount] = useState(0)
  const [captureInterval, setCaptureInterval] = useState<3 | 5 | 10 | 15 | 20 | 30>(30)
  const [framesThisCycle, setFramesThisCycle] = useState(0)
  const [totalFrames, setTotalFrames] = useState(0)
  const [lastCycleTime, setLastCycleTime] = useState<string>('–')
  const [lastResponseMs, setLastResponseMs] = useState<number | null>(null)
  const [avgResponseMs, setAvgResponseMs] = useState<number | null>(null)
  const [allMilestonesCompleted, setAllMilestonesCompleted] = useState(false)
  
  
  const [sessionStats, setSessionStats] = useState({
    totalRequests: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCost: 0,
    totalResponseTime: 0,
    modelBreakdown: {} as Record<string, { requests: number, tokens: number, cost: number }>
  })
  
  const responseTimesRef = useRef<number[]>([])
  const maxMilestoneNumberRef = useRef<number>(1)
  
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const cycleIntervalRef = useRef<number | null>(null)
  const frameBufferRef = useRef<string[]>([])
  const completionTriggeredRef = useRef(false)

  // In-memory rooms and UI modes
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

  const addDraftRow = useCallback(() => {
    setTeacherDraft(d => (d.length >= 4 ? d : [...d, { name: '', description: '', url: '' }]))
  }, [])

  const updateDraftRow = useCallback((idx: number, key: 'name' | 'description' | 'url', value: string) => {
    setTeacherDraft(d => d.map((row, i) => (i === idx ? { ...row, [key]: value } : row)))
  }, [])

  const removeDraftRow = useCallback((idx: number) => {
    setTeacherDraft(d => d.filter((_, i) => i !== idx))
  }, [])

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

  const stopShareCleanup = useCallback(() => {
    try {
      mediaStreamRef.current?.getTracks().forEach(t => t.stop())
    } catch {}
    mediaStreamRef.current = null
    
    if (cycleIntervalRef.current) {
      window.clearInterval(cycleIntervalRef.current)
      cycleIntervalRef.current = null
    }
    
    setSharing(false)
    setConnected(false)
  }, [])

  const stopShare = useCallback(async () => {
    stopShareCleanup()
    
    // Finalize session by removing active_session markers from log files
    try {
      await fetch(`${SERVER_BASE}/api/multimodal/finalize-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      })
    } catch (e) {
      console.error('Failed to finalize session:', e)
    }
  }, [stopShareCleanup])

  const applyProgressFromNumber = useCallback((milestoneNumber: number) => {
    if (!currentRoom) return
    const total = currentRoom.milestones.length
    const promoted = Math.max(maxMilestoneNumberRef.current, milestoneNumber)
    maxMilestoneNumberRef.current = promoted
    const completedCount = Math.max(0, Math.min(total, promoted - 1))
    
    // Update rooms with completed milestones
    setRooms(prev => {
      const room = prev[currentRoom.id]
      if (!room) return prev
      const nextMilestones = room.milestones.map((m, i) => ({ ...m, completed: i < completedCount }))
      return { ...prev, [room.id]: { ...room, milestones: nextMilestones } }
    })
    
    // Update current milestone index
    if (completedCount <= total - 1) {
      setCurrentMilestoneIndex(completedCount)
      // Update the ref immediately to the new active milestone
      const newActiveMilestone = currentRoom.milestones[completedCount]
      currentMilestoneRef.current = newActiveMilestone
    }
    
    if (completedCount === total && !completionTriggeredRef.current) {
      completionTriggeredRef.current = true
      setAllMilestonesCompleted(true)
      appendMessage({ id: crypto.randomUUID(), role: 'meta', text: '✅ All milestones completed. Stopping analysis…' })
      stopShare()
    }
  }, [appendMessage, currentRoom, stopShare])

  const captureFrame = useCallback(async (): Promise<string | null> => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return null
    
    const width = video.videoWidth || 1280
    const height = video.videoHeight || 720
    canvas.width = width
    canvas.height = height
    
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    
    ctx.drawImage(video, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
    return dataUrl
  }, [])

  const analyzeFrames = useCallback(async (frames: string[]) => {
    if (frames.length < 1) return
    
    // Don't process if all milestones are completed
    if (allMilestonesCompleted) return
    
    const requestStart = Date.now()
    
    try {
      // Send all milestones like Gemini Live system does
      const allMilestones = currentRoom ? currentRoom.milestones.map((m, i) => ({
        milestone_number: i + 1,
        milestone_name: m.name,
        milestone_description: m.description,
        milestone_url: m.url
      })) : []
      
      // Use currentMilestoneRef like Gemini Live system to get the active milestone
      const activeMilestone = currentMilestoneRef.current
      
      const requestBody = {
        images: frames,
        model: selectedModel,
        milestone_name: activeMilestone?.name,
        milestone_description: activeMilestone?.description,
        milestone_url: activeMilestone?.url,
        milestone_number: currentMilestoneIndex + 1,
        all_milestones: allMilestones,  // Add all milestones
        include_memory: includeMemory,
        capture_interval: captureInterval
      }

      const response = await fetch(`${SERVER_BASE}/api/multimodal/analyze`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
      })

      if (!response.ok) {
        throw new Error(`Analysis failed: ${response.statusText}`)
      }

      const data = await response.json()
      const backendSec = Number(data?.processing_time ?? 0)
      
      // Don't show response if all milestones are already completed
      if (allMilestonesCompleted) return
      
      setLastResponseMs(Math.round(backendSec * 1000))
      responseTimesRef.current.push(backendSec)
      const currentAvg = Math.round(responseTimesRef.current.reduce((a,b)=>a+b,0) / responseTimesRef.current.length)
      setAvgResponseMs(currentAvg)

      // Update session stats
      if (data.usage) {
        setSessionStats(prev => {
          const newModelBreakdown = { ...prev.modelBreakdown }
          const model = data.model_used || selectedModel
          
          if (!newModelBreakdown[model]) {
            newModelBreakdown[model] = { requests: 0, tokens: 0, cost: 0 }
          }
          
          newModelBreakdown[model].requests += 1
          newModelBreakdown[model].tokens += data.usage.total_tokens
          newModelBreakdown[model].cost += data.usage.total_cost

          return {
            totalRequests: prev.totalRequests + 1,
            totalInputTokens: prev.totalInputTokens + data.usage.input_tokens,
            totalOutputTokens: prev.totalOutputTokens + data.usage.output_tokens,
            totalCost: prev.totalCost + data.usage.total_cost,
            totalResponseTime: prev.totalResponseTime + backendSec,
            modelBreakdown: newModelBreakdown
          }
        })
      }

      // Show the analysis response - new schema
      appendMessage({ 
        id: crypto.randomUUID(), 
        role: 'model', 
        text: `Insight → ${data.insight || 'No insight available'}`
      })

      appendMessage({ 
        id: crypto.randomUUID(), 
        role: 'model', 
        text: `Status → ${data.status}${data.status_breakdown ? ` (${data.status_breakdown})` : ''}` 
      })

      // Commented out per request: display of current milestone number in UI
      // appendMessage({ 
      //   id: crypto.randomUUID(), 
      //   role: 'model', 
      //   text: `Current Milestone Number → ${data.current_milestone_number}` 
      // })

      if (data.help_type) {
        appendMessage({ 
          id: crypto.randomUUID(), 
          role: 'model', 
          text: `Help Type → ${data.help_type}` 
        })
      }


      // Simple usage metadata (commented out per request)
      // const rt = `${backendSec.toFixed(2)}s`
      // let uText = `usage — response: ${rt}`
      // 
      // if (data.usage) {
      //   uText += ` | tokens: ${data.usage.input_tokens}→${data.usage.output_tokens} | cost: $${data.usage.total_cost.toFixed(6)}`
      // }
      // 
      // appendMessage({ id: crypto.randomUUID(), role: 'meta', text: uText })

      // Apply progress based on milestone number
      if (typeof data.current_milestone_number === 'number') {
        applyProgressFromNumber(data.current_milestone_number)
      }

    } catch (error) {
      console.error('Analysis failed:', error)
      // Silently handle finalized session errors
      const errorMessage = error instanceof Error ? error.message : 'Analysis failed'
      if (errorMessage.includes('Session already finalized') || errorMessage.includes('already finalized')) {
        console.log('Session already finalized, stopping analysis')
        return
      }
      // Show other errors to user
      appendMessage({ 
        id: crypto.randomUUID(), 
        role: 'meta', 
        text: `Error: ${errorMessage}` 
      })
    }
  }, [selectedModel, currentMilestone, currentMilestoneIndex, currentRoom, appendMessage, applyProgressFromNumber, allMilestonesCompleted])



  const captureAndAnalyze = useCallback(async () => {
    setFramesThisCycle(0)
    const frames: string[] = []
    
    // Capture N frames over N seconds (1 per second)
    for (let i = 0; i < captureInterval; i++) {
      const frame = await captureFrame()
      if (frame) {
        frames.push(frame)
        setFramesThisCycle(v => v + 1)
        setTotalFrames(t => t + 1)
      }
      if (i < captureInterval - 1) {
        await new Promise(r => setTimeout(r, 1000)) // Wait 1 second between frames
      }
    }

    if (frames.length === captureInterval) {
      await analyzeFrames(frames)
      setCycleCount(c => c + 1)
      setLastCycleTime(new Date().toLocaleTimeString())
    }
  }, [captureFrame, analyzeFrames, captureInterval])

  const startShare = useCallback(async () => {
    if (sharing) return
    
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      mediaStreamRef.current = stream
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
      
      setSharing(true)
      setConnected(true)
      
      // Start the capture cycle immediately, then every N seconds
      await captureAndAnalyze()
      cycleIntervalRef.current = window.setInterval(() => {
        void captureAndAnalyze()
      }, captureInterval * 1000)
      
    } catch (error) {
      console.error('Failed to start screen share', error)
      setSharing(false)
      setConnected(false)
    }
  }, [sharing, captureAndAnalyze])

  const restartSession = useCallback(async () => {
    stopShare()
    setMessages([])
    setCycleCount(0)
    setTotalFrames(0)
    setLastResponseMs(null)
    setAvgResponseMs(null)
    setAllMilestonesCompleted(false)
    responseTimesRef.current = []
    
    // Reset session stats
    setSessionStats({
      totalRequests: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCost: 0,
      totalResponseTime: 0,
      modelBreakdown: {}
    })
    
  }, [stopShare])

  useEffect(() => {
    return () => stopShareCleanup()
  }, [stopShareCleanup])

  // Landing Page
  if (mode === 'landing') {
    return (
      <div style={{ maxWidth: 600, margin: '0 auto', padding: 32, fontFamily: 'Inter, system-ui, Arial, sans-serif', textAlign: 'center' }}>
        <h1 style={{ fontSize: 48, margin: '0 0 16px', background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
          🤖 Browser Buddy
        </h1>
        <p style={{ fontSize: 18, color: '#666', marginBottom: 24 }}>
          AI-powered learning assistant using GPT-4.1-mini and Llama-4-Scout
        </p>
        <p style={{ fontSize: 14, color: '#888', marginBottom: 48 }}>
          Advanced multimodal analysis with compressed image processing
        </p>
        <div style={{ display: 'flex', gap: 24, justifyContent: 'center' }}>
          <button
            onClick={() => { setRole('teacher'); setMode('teacher') }}
            style={{ padding: '16px 32px', fontSize: 18, border: 'none', borderRadius: 12, background: '#4CAF50', color: 'white', cursor: 'pointer' }}
          >
            👩‍🏫 I'm a Teacher
          </button>
          <button
            onClick={() => { setRole('student'); setMode('student') }}
            style={{ padding: '16px 32px', fontSize: 18, border: 'none', borderRadius: 12, background: '#2196F3', color: 'white', cursor: 'pointer' }}
          >
            🎓 I'm a Student
          </button>
        </div>
      </div>
    )
  }

  // Teacher Interface
  if (mode === 'teacher') {
    return (
      <div style={{ maxWidth: 800, margin: '0 auto', padding: 24, fontFamily: 'Inter, system-ui, Arial, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 24 }}>
          <button onClick={() => setMode('landing')} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer' }}>←</button>
          <h2 style={{ margin: '0 0 0 16px' }}>Create Learning Activity (Multimodal)</h2>
        </div>

        <div style={{ marginBottom: 24 }}>
          <h3>Define Milestones (up to 4)</h3>
          {teacherDraft.map((row, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center' }}>
              <input
                placeholder="Milestone name"
                value={row.name}
                onChange={e => updateDraftRow(idx, 'name', e.target.value)}
                style={{ flex: 1, padding: 8, border: '1px solid #ddd', borderRadius: 4 }}
              />
              <input
                placeholder="Description (optional)"
                value={row.description}
                onChange={e => updateDraftRow(idx, 'description', e.target.value)}
                style={{ flex: 1, padding: 8, border: '1px solid #ddd', borderRadius: 4 }}
              />
              <input
                placeholder="URL"
                value={row.url}
                onChange={e => updateDraftRow(idx, 'url', e.target.value)}
                style={{ flex: 1, padding: 8, border: '1px solid #ddd', borderRadius: 4 }}
              />
              {teacherDraft.length > 1 && (
                <button onClick={() => removeDraftRow(idx)} style={{ padding: 8, background: '#f44336', color: 'white', border: 'none', borderRadius: 4 }}>×</button>
              )}
            </div>
          ))}
          <button onClick={addDraftRow} disabled={teacherDraft.length >= 4} style={{ padding: '8px 16px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: 4 }}>
            + Add Milestone
          </button>
        </div>

        <button onClick={createRoom} style={{ padding: '12px 24px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 8, fontSize: 16 }}>
          Create Room
        </button>

        {currentRoomId && (
          <div style={{ marginTop: 24, padding: 16, background: '#e8f5e8', borderRadius: 8 }}>
            <h3>Room Created!</h3>
            <p><strong>Room ID:</strong> {currentRoomId}</p>
            <p>Share this ID with students to join the multimodal activity.</p>
          </div>
        )}
      </div>
    )
  }

  // Student Interface
  if (mode === 'student') {
    return (
      <div style={{ maxWidth: 600, margin: '0 auto', padding: 24, fontFamily: 'Inter, system-ui, Arial, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 24 }}>
          <button onClick={() => setMode('landing')} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer' }}>←</button>
          <h2 style={{ margin: '0 0 0 16px' }}>Join Multimodal Activity</h2>
        </div>

        {!currentRoomId ? (
          <div>
            <div style={{ marginBottom: 16 }}>
              <input
                placeholder="Enter Room ID"
                value={roomInput}
                onChange={e => setRoomInput(e.target.value.toUpperCase())}
                style={{ padding: 12, fontSize: 16, border: '1px solid #ddd', borderRadius: 8, marginRight: 8, width: 200 }}
              />
              <button
                onClick={() => joinRoom(roomInput)}
                disabled={!roomInput.trim()}
                style={{ padding: '12px 24px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 8 }}
              >
                Join Room
              </button>
            </div>
            {roomInput && !rooms[roomInput] && (
              <p style={{ color: '#f44336' }}>Room not found. Check the ID and try again.</p>
            )}
          </div>
        ) : (
          <div>
            <h3>Room: {currentRoomId}</h3>
            <p>Ready to start your multimodal learning activity!</p>
            <button
              onClick={() => setMode('activity')}
              style={{ padding: '12px 24px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: 8, fontSize: 16 }}
            >
              Start Activity
            </button>
          </div>
        )}
      </div>
    )
  }

  // Activity Interface
  if (mode === 'activity') {
    return (
      <div style={{ maxWidth: 1400, margin: '0 auto', padding: 16, fontFamily: 'Inter, system-ui, Arial, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 16 }}>
          <button onClick={() => setMode('student')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
          <h2 style={{ margin: '0 0 0 16px' }}>Multimodal Activity: {currentRoomId}</h2>
        </div>

        {/* Model Selection and Controls */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <select 
            value={selectedModel} 
            onChange={e => setSelectedModel(e.target.value as 'gpt-4.1-nano' | 'gpt-4.1-mini' | 'o4-mini' | 'gemini-2.5-flash' | 'llama4-scout' | 'mistral-medium-2508' | 'pixtral-12b-2409')}
            disabled={sharing}
            style={{ padding: '10px 12px', border: '1px solid #ccc', borderRadius: 8, fontSize: 14, background: 'white', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }}
          >
            <option value="gpt-4.1-nano">GPT-4.1-nano</option>
            <option value="gpt-4.1-mini">GPT-4.1-mini</option>
            <option value="o4-mini">o4-mini (reasoning)</option>
            <option value="gemini-2.5-flash">Gemini-2.5-Flash</option>
            <option value="llama4-scout">Llama-4-Scout</option>
            <option value="mistral-medium-2508">Mistral Medium 2508</option>
            <option value="pixtral-12b-2409">Pixtral-12B 2409</option>
          </select>
          <button onClick={startShare} disabled={sharing} style={{ padding: '10px 16px', background: sharing ? '#bdbdbd' : '#4CAF50', color: 'white', border: 'none', borderRadius: 8, fontWeight: 600, cursor: sharing ? 'not-allowed' : 'pointer' }}>
            {sharing ? 'Analyzing...' : 'Start Analysis'}
          </button>
          <button onClick={stopShare} disabled={!sharing} style={{ padding: '10px 16px', background: '#f44336', color: 'white', border: 'none', borderRadius: 8, fontWeight: 600, cursor: !sharing ? 'not-allowed' : 'pointer' }}>Stop Analysis</button>
          <button onClick={restartSession} style={{ padding: '10px 16px', background: '#2196F3', color: 'white', border: 'none', borderRadius: 8, fontWeight: 600 }}>Reset Session</button>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, padding: '6px 10px', background: '#f7f7f7', border: '1px solid #e0e0e0', borderRadius: 8 }}>
            <input 
              type="checkbox" 
              checked={includeMemory}
              onChange={e => setIncludeMemory(e.target.checked)}
              disabled={sharing}
            />
            Include Memory
          </label>
          <select 
            value={captureInterval} 
            onChange={e => setCaptureInterval(Number(e.target.value) as 3 | 5 | 10 | 15 | 20 | 30)}
            disabled={sharing}
            style={{ padding: '10px 12px', border: '1px solid #ccc', borderRadius: 8, fontSize: 14, background: 'white', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }}
          >
            <option value={3}>3 seconds</option>
            <option value={5}>5 seconds</option>
            <option value={10}>10 seconds</option>
            <option value={15}>15 seconds</option>
            <option value={20}>20 seconds</option>
            <option value={30}>30 seconds</option>
          </select>
          <span style={{ alignSelf: 'center', color: '#666', fontSize: 12 }}>
            Status: {sharing ? 'active' : 'inactive'} · {captureInterval} frames every {captureInterval} seconds · Model: {selectedModel}
          </span>
        </div>

        {/* Usage Statistics Display */}

        {/* Two-column layout */}
        <div style={{ display: 'flex', gap: 16, height: '70vh' }}>
          
          {/* Left Column - Milestone Progress */}
          <div style={{ flex: '0 0 350px', display: 'flex', flexDirection: 'column' }}>
            {currentRoom && (
              <div style={{ padding: 16, background: '#f5f5f5', borderRadius: 8, height: '100%', overflow: 'auto' }}>
                <h3 style={{ margin: '0 0 16px' }}>Milestone Progress</h3>
                
                {/* Progress bar */}
                <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
                  {currentRoom.milestones.map((m, idx) => (
                    <div
                      key={m.id}
                      style={{
                        flex: 1,
                        height: 8,
                        background: m.completed ? '#4CAF50' : '#ddd',
                        borderRadius: 4
                      }}
                    />
                  ))}
                </div>

                {/* Milestone list */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {currentRoom.milestones.map((m, idx) => (
                    <div
                      key={m.id}
                      style={{
                        padding: 12,
                        background: m.completed ? '#e8f5e8' : 'white',
                        border: `2px solid ${m.completed ? '#4CAF50' : '#ddd'}`,
                        borderRadius: 8
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                        <span style={{ fontSize: 16, marginRight: 8 }}>
                          {m.completed ? '✅' : '⚪'}
                        </span>
                        <strong>{m.name}</strong>
                      </div>
                      {m.description && <p style={{ margin: '4px 0', fontSize: 14, color: '#666' }}>{m.description}</p>}
                      <p style={{ margin: '4px 0', fontSize: 12, color: '#888' }}>
                        <a href={m.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                          🔗 {m.url}
                        </a>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Messages */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <h3 style={{ margin: '0 0 12px' }}>Multimodal AI Analysis</h3>
            <div style={{ 
              border: '1px solid #ddd', 
              borderRadius: 8, 
              padding: 12, 
              background: '#fafafa',
              flex: 1,
              overflow: 'auto'
            }}>
              {messages.length === 0 && (
                <div style={{ color: '#888', textAlign: 'center', padding: 20 }}>
                  Select a model and start screen analysis to begin monitoring your activity.
                </div>
              )}
              {messages.map(m => {
                const isInsight = m.text.startsWith('Insight →')
                const isStatus = m.text.startsWith('Status →')
                const isHelpType = m.text.startsWith('Help Type →')
                const isMeta = m.role === 'meta'

                // Modern backgrounds per type
                let background = '#e8f4fd'
                let border = '1px solid #d9e6f5'
                if (isInsight) {
                  background = 'linear-gradient(180deg, #f3f7ff 0%, #eef5ff 100%)'
                  border = '1px solid #d6e6ff'
                } else if (isStatus) {
                  background = 'linear-gradient(180deg, #f3fff7 0%, #eefaf3 100%)'
                  border = '1px solid #cfeedd'
                } else if (isHelpType) {
                  background = 'linear-gradient(180deg, #f7f3ff 0%, #f4efff 100%)'
                  border = '1px solid #e0d7ff'
                } else if (isMeta) {
                  background = m.text.includes('🎉') ? '#d4edda' : '#fff3cd'
                  border = m.text.includes('🎉') ? '1px solid #4CAF50' : '1px solid #ffe08a'
                }

                return (
                  <div key={m.id} style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 10 }}>
                    <div style={{
                      background,
                      color: '#0f172a',
                      padding: '10px 14px',
                      borderRadius: 10,
                      maxWidth: '90%',
                      fontSize: isMeta ? 12 : 14,
                      border,
                      boxShadow: '0 1px 2px rgba(16,24,40,0.04)'
                    }}>
                      {m.text}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Hidden video/canvas */}
        <div style={{ height: 0, overflow: 'hidden' }}>
          <video ref={videoRef} playsInline muted style={{ width: 0, height: 0 }} />
          <canvas ref={canvasRef} style={{ width: 0, height: 0 }} />
        </div>
      </div>
    )
  }

  return null
}
