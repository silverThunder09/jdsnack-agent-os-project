import type { ApiErrorCode } from '../../types/diagnosis'

export const ANALYSIS_FEATURE_TASK_KEYS = ['match', 'sentence'] as const
export type AnalysisTaskKey = 'resume' | (typeof ANALYSIS_FEATURE_TASK_KEYS)[number]
export type AnalysisTaskStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped'
export type AnalysisRunStatus = 'idle' | 'running' | 'succeeded' | 'partial-failure' | 'failed'
export type AnalysisProgressStage = 'preparing' | 'analyzing' | 'terminal'

export interface AnalysisProgressTask {
  status: AnalysisTaskStatus
  message?: string
  code?: ApiErrorCode
}

export interface AnalysisProgressState {
  runId: number
  status: AnalysisRunStatus
  currentStage: AnalysisProgressStage
  tasks: Partial<Record<AnalysisTaskKey, AnalysisProgressTask>>
}

export const ANALYSIS_TASK_LABELS: Record<AnalysisTaskKey, string> = {
  resume: '이력서 분석',
  match: 'JD 적합도',
  sentence: '문장 첨삭',
}

const TERMINAL_TASK_STATUSES: AnalysisTaskStatus[] = ['succeeded', 'failed', 'skipped']

function isTerminalTask(task: AnalysisProgressTask | undefined): boolean {
  return task ? TERMINAL_TASK_STATUSES.includes(task.status) : true
}

function isPendingOrRunning(task: AnalysisProgressTask | undefined): boolean {
  return task?.status === 'pending' || task?.status === 'running'
}

export function createIdleAnalysisProgressState(): AnalysisProgressState {
  return {
    runId: 0,
    status: 'idle',
    currentStage: 'terminal',
    tasks: {},
  }
}

export function createAnalysisProgressState(runId: number): AnalysisProgressState {
  return {
    runId,
    status: 'running',
    currentStage: 'preparing',
    tasks: {
      resume: { status: 'pending' },
      match: { status: 'pending' },
      sentence: { status: 'pending' },
    },
  }
}

function deriveStage(state: AnalysisProgressState): AnalysisProgressStage {
  if (isPendingOrRunning(state.tasks.resume)) return 'preparing'

  if (ANALYSIS_FEATURE_TASK_KEYS.some((key) => isPendingOrRunning(state.tasks[key]))) {
    return 'analyzing'
  }

  return 'terminal'
}

function deriveStatus(state: AnalysisProgressState): AnalysisRunStatus {
  const tasks = Object.values(state.tasks)
  if (tasks.some((task) => !isTerminalTask(task))) return 'running'

  if (state.tasks.resume?.status === 'failed') return 'failed'

  const featureTasks = ANALYSIS_FEATURE_TASK_KEYS
    .map((key) => state.tasks[key])
    .filter((task): task is AnalysisProgressTask => Boolean(task))
  const hasFailure = featureTasks
    .some((task) => task?.status === 'failed')

  if (hasFailure) {
    return featureTasks.some((task) => task.status === 'succeeded')
      ? 'partial-failure'
      : 'failed'
  }

  return 'succeeded'
}

export function updateAnalysisTask(
  state: AnalysisProgressState,
  key: AnalysisTaskKey,
  status: AnalysisTaskStatus,
  details: Pick<AnalysisProgressTask, 'message' | 'code'> = {},
): AnalysisProgressState {
  if (!state.tasks[key]) return state

  const nextState: AnalysisProgressState = {
    ...state,
    tasks: {
      ...state.tasks,
      [key]: {
        status,
        message: details.message,
        code: details.code,
      },
    },
  }

  return {
    ...nextState,
    status: deriveStatus(nextState),
    currentStage: deriveStage(nextState),
  }
}
