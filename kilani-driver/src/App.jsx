import React, { useEffect, useState } from 'react'
import { useApp } from './store.jsx'
import Login from './pages/Login.jsx'
import Main from './pages/Main.jsx'
import Chat from './pages/Chat.jsx'

export default function App() {
  const { me, ready, toast, logout } = useApp()
  const [tab, setTab] = useState('main')
  useEffect(() => { try { const t = localStorage.getItem('kl_theme'); if (t) document.documentElement.dataset.theme = t } catch {} }, [])
  if (!ready) return <div className="p-6 text-mute">...</div>
  return (
    <div className="h-full flex flex-col">
      {toast && <div className={`fixed top-3 inset-x-3 z-[60] rounded-xl px-4 py-3 text-center font-bold shadow-xl ${toast.kind === 'bad' ? 'bg-bad text-white' : 'bg-ok text-white'}`}>{toast.msg}</div>}
      {!me ? <Login /> : me.role !== 'driver' ? <div className="p-8 text-center"><p className="font-bold mb-3">التطبيق ده للسواقين بس.</p><button onClick={logout} className="text-brand underline">خروج</button></div> : (<>
        <header className="flex items-center justify-between px-4 py-3 bg-card border-b border-line safe-t"><div><div className="font-extrabold">🚗 سواق الكيلاني</div><div className="text-xs text-mute">{me.name}</div></div><button onClick={logout} className="text-sm text-mute">خروج</button></header>
        <main className="flex-1 overflow-auto"><div className="max-w-xl mx-auto w-full">{tab === 'main' ? <Main /> : <Chat />}</div></main>
        <nav className="bg-card border-t border-line grid grid-cols-2 safe-b">{[['main', '🚗', 'تكاليفي والتتبع'], ['chat', '💬', 'الشات']].map(([k, i, t]) => <button key={k} onClick={() => setTab(k)} className={`py-2.5 text-sm ${tab === k ? 'text-brand font-bold' : 'text-mute'}`}><div className="text-xl">{i}</div>{t}</button>)}</nav></>)}
    </div>)
}
