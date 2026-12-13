let voices: SpeechSynthesisVoice[] = []

function loadVoices() {
  if (typeof speechSynthesis === 'undefined') return
  voices = speechSynthesis.getVoices()
}
if (typeof speechSynthesis !== 'undefined') {
  loadVoices()
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices)
}

export const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

export function speak(text: string, lang: string) {
  if (!speechSupported) return false
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = lang
  const base = lang.split('-')[0]
  const v = voices.find((x) => x.lang === lang) ?? voices.find((x) => x.lang.startsWith(base))
  if (v) u.voice = v
  u.rate = 0.95
  speechSynthesis.speak(u)
  return true
}
