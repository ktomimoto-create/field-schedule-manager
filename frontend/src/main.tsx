import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import TooltipLayer from './components/shared/TooltipLayer'
import SessionGate from './sessionGate/SessionGate'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionGate>
      <App />
    </SessionGate>
    <TooltipLayer />
  </StrictMode>,
)
