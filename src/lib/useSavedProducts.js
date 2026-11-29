import { useMemo, useSyncExternalStore } from 'react'

const KEY = 'camaraza:reventa:guardados:v1'
const listeners = new Set()
let fallback = '[]'
let storageUnavailable = false

function snapshot() {
  if (!storageUnavailable) {
    try { fallback = window.localStorage.getItem(KEY) || '[]' } catch { storageUnavailable = true }
  }
  return fallback
}

export function savedProductIds(raw) {
  try {
    const parsed = JSON.parse(raw)
    return new Set(Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : [])
  } catch { return new Set() }
}

function notify() { listeners.forEach(listener => listener()) }
function sync(event) { if (event.key === null || event.key === KEY) notify() }
function subscribe(listener) {
  if (!listeners.size) window.addEventListener('storage', sync)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', sync)
  }
}

export function toggleSavedProduct(id) {
  const ids = savedProductIds(snapshot())
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  fallback = JSON.stringify([...ids])
  try { window.localStorage.setItem(KEY, fallback); storageUnavailable = false } catch { storageUnavailable = true }
  notify()
}

export function useSavedProducts() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '[]')
  return useMemo(() => savedProductIds(raw), [raw])
}
