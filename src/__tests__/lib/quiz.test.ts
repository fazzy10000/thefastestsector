import { describe, expect, it } from 'vitest'
import { isTrueFalseQuestion, quizQuestionShapeError } from '../../lib/quiz'

describe('quiz question shape', () => {
  it('recognises a true or false question', () => {
    expect(isTrueFalseQuestion({ options: ['True', 'False'] })).toBe(true)
    expect(isTrueFalseQuestion({ options: [' True ', 'False'] })).toBe(true)
    expect(isTrueFalseQuestion({ options: ['A', 'B', 'C', 'D'] })).toBe(false)
    expect(isTrueFalseQuestion({ options: ['False', 'True'] })).toBe(false)
    expect(isTrueFalseQuestion({ options: ['Yes', 'No'] })).toBe(false)
  })

  it('accepts two, three, or four filled options with a valid answer', () => {
    expect(quizQuestionShapeError({ options: ['True', 'False'], correctIndex: 1 }, 0)).toBeNull()
    expect(quizQuestionShapeError({ options: ['A', 'B', 'C'], correctIndex: 2 }, 0)).toBeNull()
    expect(quizQuestionShapeError({ options: ['A', 'B', 'C', 'D'], correctIndex: 0 }, 0)).toBeNull()
  })

  it('rejects a bad option list or answer', () => {
    expect(quizQuestionShapeError({ options: ['Only'], correctIndex: 0 }, 0)).toMatch(/2 to 4/)
    expect(quizQuestionShapeError({ options: ['A', 'B', 'C', 'D', 'E'], correctIndex: 0 }, 1)).toMatch(/Question 2/)
    expect(quizQuestionShapeError({ options: ['A', ' '], correctIndex: 0 }, 0)).toMatch(/every option/)
    expect(quizQuestionShapeError({ options: ['True', 'False'], correctIndex: -1 }, 0)).toMatch(/correct answer/)
    expect(quizQuestionShapeError({ options: ['True', 'False'], correctIndex: 2 }, 0)).toMatch(/correct answer/)
    expect(quizQuestionShapeError({ options: ['True', 'False'], correctIndex: 1.5 }, 0)).toMatch(/correct answer/)
  })
})
