import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Navbar from '../../components/Navbar'

const settingsState = vi.hoisted(() => ({
  siteTagline: 'Custom tagline only',
  brandDescriptor: '',
  socialLinks: {
    twitter: '',
    instagram: '',
    linkedin: '',
    tiktok: '',
    discord: '',
    email: '',
  },
}))

vi.mock('../../hooks/useDarkMode', () => ({
  useDarkMode: () => ({ dark: false, toggle: vi.fn() }),
}))

vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({
    settings: settingsState,
    loading: false,
    fetchSettings: vi.fn(),
    saveSettings: vi.fn(),
  }),
}))

describe('Navbar brand descriptor', () => {
  beforeEach(() => {
    settingsState.siteTagline = 'Custom tagline only'
    settingsState.brandDescriptor = ''
  })

  it('hides the brand descriptor when it is blank', () => {
    render(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>,
    )

    expect(screen.getByText('Custom tagline only')).toBeInTheDocument()
    expect(screen.queryByText('Motorsport, unpacked.')).not.toBeInTheDocument()
  })

  it('shows the brand descriptor under the tagline when it is set', () => {
    settingsState.brandDescriptor = 'Motorsport, unpacked.'
    render(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>,
    )

    const tagline = screen.getByText('Custom tagline only')
    const descriptor = screen.getByText('Motorsport, unpacked.')
    expect(tagline.compareDocumentPosition(descriptor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
