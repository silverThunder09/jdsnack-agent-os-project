import { describe, expect, it } from 'vitest'
import {
  createAnalysisProgressState,
  updateAnalysisTask,
} from './analysisProgressState'

function completeTask(state: ReturnType<typeof createAnalysisProgressState>, key: Parameters<typeof updateAnalysisTask>[1]) {
  return updateAnalysisTask(state, key, 'succeeded')
}

describe('analysis progress state', () => {
  it('starts with resume validation and JD matching only', () => {
    const state = createAnalysisProgressState(1)

    expect(Object.keys(state.tasks)).toEqual(['resume', 'match'])
  })

  it('stays running until every task is terminal', () => {
    let state = createAnalysisProgressState(1)
    state = updateAnalysisTask(state, 'resume', 'running')
    state = completeTask(state, 'resume')
    state = updateAnalysisTask(state, 'match', 'running')

    expect(state.status).toBe('running')
    expect(state.currentStage).toBe('analyzing')

    state = completeTask(state, 'match')

    expect(state.status).toBe('succeeded')
    expect(state.currentStage).toBe('terminal')
  })

  it('reports partial failure when the JD match fails', () => {
    let state = createAnalysisProgressState(1)
    state = completeTask(state, 'resume')
    state = updateAnalysisTask(state, 'match', 'failed', { message: 'JD 적합도 요청이 실패했습니다.' })

    expect(state.status).toBe('failed')
    expect(state.tasks.match?.message).toBe('JD 적합도 요청이 실패했습니다.')
  })

  it('reports a failed run when resume analysis fails', () => {
    let state = createAnalysisProgressState(1)
    state = updateAnalysisTask(state, 'resume', 'failed', { message: '이력서 분석 실패' })
    state = updateAnalysisTask(state, 'match', 'skipped')

    expect(state.status).toBe('failed')
    expect(state.currentStage).toBe('terminal')
  })
})
