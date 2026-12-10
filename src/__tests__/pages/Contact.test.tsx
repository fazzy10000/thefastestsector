import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Contact from '../../pages/Contact'

function stubFetch(settings: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input)
      if (url.startsWith('/api/settings')) {
        return new Response(JSON.stringify({ settings }), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    }),
  )
}

describe('Contact page', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('hides the intro paragraph when the setting is empty', async () => {
    stubFetch({})
    render(
      <MemoryRouter>
        <Contact />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'thefastestsector@gmail.com' })).toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: 'Contact' })).toBeInTheDocument()
    expect(screen.queryByText('Questions, corrections, and story ideas are welcome.')).not.toBeInTheDocument()
  })

  it('shows the intro paragraph under the heading and before the email', async () => {
    const intro = 'Questions, corrections, and story ideas are welcome.'
    stubFetch({ contactIntro: intro })
    render(
      <MemoryRouter>
        <Contact />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText(intro)).toBeInTheDocument()
    })

    const heading = screen.getByRole('heading', { name: 'Contact' })
    const paragraph = screen.getByText(intro)
    const email = screen.getByRole('link', { name: 'thefastestsector@gmail.com' })
    expect(heading.compareDocumentPosition(paragraph) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(paragraph.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
