import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import QuizPage from '../../pages/QuizPage'
import type { Quiz } from '../../lib/types'

const quiz: Quiz = {
  id: 'mixed',
  title: 'Mixed quiz',
  slug: 'mixed',
  description: 'Both kinds of question.',
  category: 'formula-1',
  featuredImage: '',
  status: 'published',
  createdAt: 1,
  updatedAt: 1,
  questions: [
    {
      id: 'mc',
      question: 'Which option is right?',
      options: ['Alpha', 'Bravo', 'Charlie', 'Delta'],
      correctIndex: 2,
      explanation: 'Charlie is right.',
    },
    {
      id: 'tf',
      question: 'Was it true?',
      options: ['True', 'False'],
      correctIndex: 0,
      explanation: 'It was true.',
    },
  ],
}

vi.mock('../../hooks/useQuizzes', () => ({
  useQuizzes: () => ({
    getQuizBySlug: vi.fn(async () => quiz),
  }),
}))

function renderQuiz() {
  return render(
    <MemoryRouter initialEntries={['/quiz/mixed']}>
      <Routes>
        <Route path="/quiz/:slug" element={<QuizPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('QuizPage', () => {
  it('keeps letter badges on multiple choice and drops them for true or false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    const user = userEvent.setup()
    renderQuiz()

    expect(await screen.findByRole('button', { name: /Alpha/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Delta/ })).toHaveTextContent('D')

    await user.click(screen.getByRole('button', { name: /Charlie/ }))
    expect(screen.getByText('Correct!')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next question' }))

    expect(screen.getByRole('button', { name: 'True' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'False' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'True' })).not.toHaveTextContent('A')
    expect(screen.getByRole('button', { name: 'False' })).not.toHaveTextContent('B')

    await user.click(screen.getByRole('button', { name: 'True' }))
    expect(screen.getByText('Correct!')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'See results' }))
    expect(screen.getByText('Pole Position!')).toBeInTheDocument()
  })

  it('marks a wrong true or false answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    const user = userEvent.setup()
    renderQuiz()
    await screen.findByRole('button', { name: /Alpha/ })
    await user.click(screen.getByRole('button', { name: /Charlie/ }))
    await user.click(screen.getByRole('button', { name: 'Next question' }))
    await user.click(screen.getByRole('button', { name: 'False' }))
    expect(screen.getByText('Not quite.')).toBeInTheDocument()
  })
})
