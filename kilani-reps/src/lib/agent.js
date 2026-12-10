// أدوات المساعد الذكي: تسجيل الصوت (بيقفل لوحده لما المندوب يسكت)، تشغيل صوت السيرفر (شاب مصري)، وفهم «أيوه/لأ».
import { raw, ApiError } from './api.js'
import { norm } from './voice.js'

let el = null
const SILENT = 'data:audio/mpeg;base64,//uQxAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAACAAACcQCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgP////////////////////////////////8AAAAATGF2YzU4LjEzAAAAAAAAAAAAAAAAJAAAAAAAAAAAAnGN7k4F'
// لازم تتنادى جوه دوسة المندوب (iOS بيمنع الصوت التلقائي غير كده)
export function unlockAudio() { try { el = el || new Audio(); el.src = SILENT; el.play().catch(() => {}) } catch {} }
export function stopAudio() { try { el?.pause() } catch {} try { speechSynthesis.cancel() } catch {} }

export async function startRecording(onStop) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 16000 } })
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((m) => globalThis.MediaRecorder?.isTypeSupported?.(m)) || ''
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
  const chunks = []
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext
  const ac = new AC(), an = ac.createAnalyser(); an.fftSize = 1024
  ac.createMediaStreamSource(stream).connect(an)
  const buf = new Uint8Array(an.fftSize)
  let spoke = false, silentSince = 0, done = false, base = 0, n = 0
  const t0 = Date.now()
  const finish = () => { if (done) return; done = true; clearInterval(iv); try { rec.stop() } catch {} }
  const iv = setInterval(() => {
    an.getByteTimeDomainData(buf)
    let s = 0; for (const v of buf) { const d = (v - 128) / 128; s += d * d }
    const rms = Math.sqrt(s / buf.length), now = Date.now()
    if (now - t0 < 400) { base = Math.max(base, rms); n++; return }       // نعاير ضوضاء المكان أول ربع ثانية
    const thr = Math.max(0.035, base * 2.5)
    if (rms > thr) { spoke = true; silentSince = 0 }
    else if (spoke) { if (!silentSince) silentSince = now; else if (now - silentSince > 750) finish() }
    if (!spoke && now - t0 > 8000) finish()
    if (now - t0 > 25000) finish()
  }, 80)
  rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); try { ac.close() } catch {}; onStop(spoke ? new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }) : null) }
  rec.start()
  return { stop: finish }
}

export function browserSpeak(text) {
  return new Promise((res) => {
    try {
      const vs = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('ar'))
      const v = vs.find((x) => /ar[-_]EG/i.test(x.lang) && !/female|salma|laila|hoda/i.test(x.name)) || vs.find((x) => !/female|salma|laila|hoda/i.test(x.name)) || vs[0]
      const u = new SpeechSynthesisUtterance(text); u.lang = 'ar-EG'; if (v) u.voice = v; u.pitch = 0.8; u.rate = 0.95
      u.onend = u.onerror = () => res(); speechSynthesis.cancel(); speechSynthesis.speak(u)
    } catch { res() }
  })
}

// تشغيل صوت جاي من السيرفر (base64 mp3). مفيش صوت بديل: لو مفيش صوت بنكتفي بالنص عشان الصوت يفضل واحد (شاب مصري)
export function playB64(b64) {
  return new Promise((res) => {
    if (!b64) return res()
    try { el = el || new Audio(); el.onended = () => res(); el.onerror = () => res(); el.src = 'data:audio/mpeg;base64,' + b64; el.play().catch(() => res()) } catch { res() }
  })
}
export const warm = () => { try { fetch((import.meta.env?.VITE_API_URL || '').replace(/\/$/, '') + '/api/agent/warm').catch(() => {}) } catch {} }
const b64json = (o) => { try { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))) } catch { return '' } }

// قراءة ردّ NDJSON: كل سطر حدث. الأول «reply» (نص + إجراءات) والتاني «audio» بعد ما الصوت يجهز.
async function readEvents(r, onEvent) {
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new ApiError(r.status, typeof j.detail === 'string' ? j.detail : 'خطأ ' + r.status) }
  if (!r.body?.getReader) { const t = await r.text(); t.split('\n').filter(Boolean).forEach((l) => onEvent(JSON.parse(l))); return }
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = ''
  for (;;) {
    const { done, value } = await rd.read(); if (done) break
    buf += dec.decode(value, { stream: true })
    let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) { try { onEvent(JSON.parse(l)) } catch {} } }
  }
  if (buf.trim()) { try { onEvent(JSON.parse(buf)) } catch {} }
}
// ctx = {history, draft, customer_id, mode}
export const voiceCall = async (blob, ctx, onEvent) => readEvents(await raw('/agent/voice', { body: blob, type: blob.type, headers: { 'X-Ctx': b64json(ctx || {}) } }), onEvent)
export const talkCall = async (text, ctx, onEvent) => readEvents(await raw('/agent/talk', { body: JSON.stringify({ text, history: ctx?.history || [], draft: ctx?.draft || null, customer_id: ctx?.customer_id || null, mode: ctx?.mode || null }), type: 'application/json' }), onEvent)
export const execCall = async (p, onEvent) => readEvents(await raw('/agent/exec', { body: JSON.stringify({ kind: p.kind, payload: p.payload, summary: p.summary || null }), type: 'application/json' }), onEvent)

const YES = ['ايوه', 'ايوا', 'اه', 'تمام', 'ماشي', 'سجل', 'سجلها', 'سجله', 'نفذ', 'نفذها', 'احفظ', 'احفظها', 'يلا', 'اوكي', 'اكيد', 'صح', 'مظبوط', 'اعمل', 'ok', 'اوك'].map(norm)
const NO = ['لا', 'لأ', 'الغي', 'الغيها', 'الغيه', 'سيبك', 'وقف', 'بلاش', 'لغي', 'لاء'].map(norm)
export function yesNo(text) {
  const w = norm(text).split(' ').filter(Boolean)
  if (!w.length || w.length > 3) return null
  const no = w.some((x) => NO.includes(x)), yes = w.some((x) => YES.includes(x))
  if (no && w.length <= 2) return 'no'
  if (yes && !no) return 'yes'
  return null
}
