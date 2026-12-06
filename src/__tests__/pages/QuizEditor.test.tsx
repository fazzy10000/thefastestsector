import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import QuizEditor from '../../pages/admin/QuizEditor'

const { createQuiz } = vi.hoisted(() => ({
  createQuiz: vi.fn(async () => 'quiz-new'),
}))

vi.mock('../../components/admin/MediaPicker', () => ({
  default: () => null,
}))

vi.mock('../../hooks/useQuizzes', () => ({
  useQuizzes: () => ({
    getQuiz: vi.fn(async () => null),
    createQuiz,
    updateQuiz: vi.fn(),
  }),
}))

function optionInput(label: string): HTMLInputElement {
  const field = screen.getAllByText(label).find((node) => node.tagName === 'LABEL' && node.className.includes('block'))
  const input = field?.parentElement?.querySelector('input')
  if (!(input instanceof HTMLInputElement)) throw new Error(`Missing ${label}`)
  return input
}

describe('QuizEditor', () => {
  it('starts as four multiple-choice options and can switch to true or false', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/admin/quiz/new']}>
        <QuizEditor />
      </MemoryRouter>,
    )

    expect(optionInput('Option 1')).toBeInTheDocument()
    expect(optionInput('Option 4')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'True / False' }))
    expect(screen.queryByText('Option 1', { selector: 'label.block' })).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'True' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'False' })).toBeInTheDocument()
  })

  it('keeps the question text and restores typed options when switching back', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/admin/quiz/new']}>
        <QuizEditor />
      </MemoryRouter>,
    )

    const question = screen.getByText('Question').parentElement?.querySelector('textarea')
    if (!(question instanceof HTMLTextAreaElement)) throw new Error('Missing question')
    await user.type(question, 'Who won?')
    await user.type(optionInput('Option 1'), 'Norris')
    await user.type(screen.getByPlaceholderText('Shown after the player answers.'), 'He did.')

    await user.click(screen.getByRole('radio', { name: 'True / False' }))
    expect(question).toHaveValue('Who won?')
    expect(screen.getByPlaceholderText('Shown after the player answers.')).toHaveValue('He did.')

    await user.click(screen.getByRole('radio', { name: 'Multiple choice' }))
    expect(optionInput('Option 1')).toHaveValue('Norris')
    expect(question).toHaveValue('Who won?')
  })

  it('saves a true or false question with True and False', async () => {
    const user = userEvent.setup()
    createQuiz.mockClear()
    render(
      <MemoryRouter initialEntries={['/admin/quiz/new']}>
        <QuizEditor />
      </MemoryRouter>,
    )

    await user.type(screen.getByPlaceholderText('e.g. How Well Do You Know F1 2026?'), 'Pole quiz')
    const question = screen.getByText('Question').parentElement?.querySelector('textarea')
    if (!(question instanceof HTMLTextAreaElement)) throw new Error('Missing question')
    await user.type(question, 'Was it his first Ferrari pole?')
    await user.click(screen.getByRole('radio', { name: 'True / False' }))
    await user.click(screen.getByRole('radio', { name: 'False' }))
    await user.type(screen.getByPlaceholderText('Shown after the player answers.'), 'It was his 105th.')
    await user.click(screen.getByRole('button', { name: /Save as draft/i }))

    expect(createQuiz).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Pole quiz',
        questions: [
          expect.objectContaining({
            options: ['True', 'False'],
            correctIndex: 1,
          }),
        ],
      }),
    )
  })

  it('still requires all four multiple-choice options', async () => {
    const user = userEvent.setup()
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    render(
      <MemoryRouter initialEntries={['/admin/quiz/new']}>
        <QuizEditor />
      </MemoryRouter>,
    )

    await user.type(screen.getByPlaceholderText('e.g. How Well Do You Know F1 2026?'), 'Incomplete')
    const question = screen.getByText('Question').parentElement?.querySelector('textarea')
    if (!(question instanceof HTMLTextAreaElement)) throw new Error('Missing question')
    await user.type(question, 'Pick one')
    await user.type(optionInput('Option 1'), 'Only this')
    await user.type(screen.getByPlaceholderText('Shown after the player answers.'), 'Because.')
    await user.click(screen.getByRole('button', { name: /Save as draft/i }))

    expect(alert).toHaveBeenCalledWith('Question 1: all four options are required.')
    alert.mockRestore()
  })
})
