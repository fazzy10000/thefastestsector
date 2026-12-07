import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Node 25+ exposes a global localStorage that stays undefined unless
// --localstorage-file is set, which hides jsdom's storage from the tests.
function installTestStorage() {
  const fromWindow = window.localStorage
  if (fromWindow && fromWindow !== (globalThis as { localStorage?: Storage }).localStorage) {
    try {
      fromWindow.getItem('tfs-storage-probe')
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: fromWindow,
      })
      return
    } catch {
      // fall through to an in-memory store
    }
  }
  const memory = new Map<string, string>()
  const storage: Storage = {
    get length() {
      return memory.size
    },
    clear() {
      memory.clear()
    },
    getItem(key) {
      return memory.has(key) ? memory.get(key)! : null
    },
    key(index) {
      return [...memory.keys()][index] ?? null
    },
    removeItem(key) {
      memory.delete(key)
    },
    setItem(key, value) {
      memory.set(String(key), String(value))
    },
  }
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

installTestStorage()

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
