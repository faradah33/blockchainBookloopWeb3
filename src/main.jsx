import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { PhantomWalletProvider } from './PhantomWalletProvider.jsx'
import './DashboardDesignSystem.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <PhantomWalletProvider>
      <App />
    </PhantomWalletProvider>
  </StrictMode>,
)
