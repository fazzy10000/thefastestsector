import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import About from '../../pages/About'

function stubFetch(settings: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input)
      if (url.startsWith('/api/settings')) {
        return new Response(JSON.stringify({ settings }), { status: 200 })
      }
      if (url.startsWith('/api/team-page')) {
        return new Response(JSON.stringify({ members: [] }), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    }),
  )
}

describe('About page', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('hides Our Mission when the setting is empty', async () => {
    stubFetch({})
    render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Team profiles coming soon.')).toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: 'Our Story' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Our Mission' })).not.toBeInTheDocument()
  })

  it('shows Our Mission under Our Story when the setting is set', async () => {
    stubFetch({ ourMission: 'Tell the stories between the sectors.' })
    render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Our Mission' })).toBeInTheDocument()
    })
    expect(screen.getByText('Tell the stories between the sectors.')).toBeInTheDocument()

    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    expect(headings.indexOf('Our Mission')).toBe(headings.indexOf('Our Story') + 1)
  })
})
