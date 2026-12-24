import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
// 打印样式统一在入口引入一次（须放在基础样式之后，保证 @media print 规则最后生效）
import './styles/print.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
