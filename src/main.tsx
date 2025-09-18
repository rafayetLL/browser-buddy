import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
// import { App } from './ui/App'
import { MultimodalApp } from './ui/MultimodalApp'
import { App } from './ui/GeminiVideoUnderstanding'

function AppRouter() {
  const [system, setSystem] = useState<'gemini' | 'multimodal' | null>(null)

  if (system === 'gemini') {
    return (
      <div>
        <div style={{ 
          position: 'fixed', 
          top: 16, 
          right: 16, 
          zIndex: 1000, 
          display: 'flex', 
          gap: 8,
          background: 'transparent',
          padding: 8,
          borderRadius: 8,
          boxShadow: 'none'
        }}>
          <button 
            onClick={() => setSystem(null)}
            style={{ 
              display: 'flex', 
              alignItems: 'center',
              gap: 8,
              padding: '10px 18px', 
              background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', 
              color: 'white', 
              border: 'none', 
              borderRadius: 9999, 
              fontSize: 14, 
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 4px 10px rgba(118,75,162,0.25)',
              transition: 'background-color 0.2s ease, box-shadow 0.2s ease'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'linear-gradient(135deg, #5a6ee5 0%, #6b4aa8 100%)'; e.currentTarget.style.boxShadow = '0 6px 14px rgba(118,75,162,0.35)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'; e.currentTarget.style.boxShadow = '0 4px 10px rgba(118,75,162,0.25)'; }}
          >
            ← Back to System Selection
          </button>
        </div>
        <App />
      </div>
    )
  }

  if (system === 'multimodal') {
    return (
      <div>
        <div style={{ 
          position: 'fixed', 
          top: 16, 
          right: 16, 
          zIndex: 1000, 
          display: 'flex', 
          gap: 8,
          background: 'transparent',
          padding: 8,
          borderRadius: 8,
          boxShadow: 'none'
        }}>
          <button 
            onClick={() => setSystem(null)}
            style={{ 
              display: 'flex', 
              alignItems: 'center',
              gap: 8,
              padding: '10px 18px', 
              background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', 
              color: 'white', 
              border: 'none', 
              borderRadius: 9999, 
              fontSize: 14, 
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 4px 10px rgba(118,75,162,0.25)',
              transition: 'background-color 0.2s ease, box-shadow 0.2s ease'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'linear-gradient(135deg, #5a6ee5 0%, #6b4aa8 100%)'; e.currentTarget.style.boxShadow = '0 6px 14px rgba(118,75,162,0.35)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'; e.currentTarget.style.boxShadow = '0 4px 10px rgba(118,75,162,0.25)'; }}
          >
            ← Back to System Selection
          </button>
        </div>
        <MultimodalApp />
      </div>
    )
  }

  // System selection page
  return (
    <div style={{ 
      maxWidth: 800, 
      margin: '0 auto', 
      padding: 64, 
      fontFamily: 'Inter, system-ui, Arial, sans-serif', 
      textAlign: 'center',
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center'
    }}>
      <h1 style={{ 
        fontSize: 56, 
        margin: '0 0 24px', 
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', 
        WebkitBackgroundClip: 'text', 
        WebkitTextFillColor: 'transparent' 
      }}>
        🤖 StudyBuds AI
      </h1>
      <p style={{ fontSize: 20, color: '#666', marginBottom: 48 }}>
        Choose your AI learning assistant system
      </p>
      
      <div style={{ display: 'flex', gap: 32, justifyContent: 'center', flexWrap: 'nowrap' }}>
        {/* Gemini Live API System */}
        <div style={{ 
          padding: 32, 
          border: '2px solid #ddd', 
          borderRadius: 16, 
          maxWidth: 350,
          background: 'linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)'
        }}>
          <h2 style={{ fontSize: 28, margin: '0 0 16px', color: '#333' }}>🔥 Gemini Live API</h2>
          <p style={{ fontSize: 16, color: '#666', marginBottom: 24, lineHeight: 1.5 }}>
            Real-time streaming analysis with Google's Gemini Live API. 
            Instant responses with WebSocket connectivity.
          </p>
          <div style={{ marginBottom: 24, fontSize: 14, color: '#888' }}>
            <div>✨ Real-time streaming</div>
            <div>⚡ Ultra-low latency</div>
            <div>🔄 WebSocket connection</div>
            <div>📡 Live API integration</div>
          </div>
          <button
            onClick={() => setSystem('gemini')}
            style={{ 
              padding: '16px 32px', 
              fontSize: 18, 
              border: 'none', 
              borderRadius: 12, 
              background: '#4285f4', 
              color: 'white', 
              cursor: 'pointer',
              width: '100%'
            }}
          >
            Use Gemini Live
          </button>
        </div>

        {/* Multimodal System */}
        <div style={{ 
          padding: 32, 
          border: '2px solid #ddd', 
          borderRadius: 16, 
          maxWidth: 350,
          background: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)'
        }}>
          <h2 style={{ fontSize: 28, margin: '0 0 16px', color: '#333' }}>🔬 Multimodal System</h2>
          <p style={{ fontSize: 16, color: '#666', marginBottom: 24, lineHeight: 1.5 }}>
            Advanced analysis with GPT-4.1-nano, GPT-4.1-mini, and Llama-4-Scout.
            Compressed image processing with model selection.
          </p>
          <div style={{ marginBottom: 24, fontSize: 14, color: '#888' }}>
            <div>🧠 Multiple AI models</div>
            <div>🗜️ Image compression</div>
            <div>⚙️ Model selection</div>
            <div>📊 Detailed analytics</div>
          </div>
          <button
            onClick={() => setSystem('multimodal')}
            style={{
              padding: '16px 32px', 
              fontSize: 18, 
              border: 'none', 
              borderRadius: 12, 
              background: '#ff6b6b', 
              color: 'white', 
              cursor: 'pointer',
              width: '100%'
            }}
          >
            Use Multimodal
          </button>
        </div>
      </div>
      
      <div style={{ marginTop: 48, fontSize: 14, color: '#888' }}>
        Both systems provide the same core functionality with different AI backends
      </div>
    </div>
  )
}

const root = createRoot(document.getElementById('root')!)
root.render(
  <React.StrictMode>
    <AppRouter />
  </React.StrictMode>
)


