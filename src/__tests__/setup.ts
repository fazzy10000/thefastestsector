import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Node 25+ exposes a global localStorage getter that returns undefined unless
// --localstorage-file is set, which shadows jsdom and breaks tests that call
// localStorage at import time. Install a working Storage when that happens.
function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null
    },
    key(index: number) {
      return [...store.keys()][index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value))
    },
  }
}

function ensureLocalStorage() {
  if (typeof globalThis.localStorage?.clear === 'function') return

  const storage =
    typeof window.localStorage?.clear === 'function' ? window.localStorage : createMemoryStorage()

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: storage,
  })
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: storage,
  })
}

ensureLocalStorage()

afterEach(() => {
  cleanup()
  try {
    localStorage.clear()
  } catch {
    // Node may not expose localStorage without --localstorage-file
  }
  document.documentElement.classList.remove('dark')
  vi.unstubAllGlobals()
})

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})
