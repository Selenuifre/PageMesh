import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './styles/typography.css'
import './styles/tokens.css'
import './styles/app.css'
import './styles/content-design.css'
import './styles/surfaces.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
)
