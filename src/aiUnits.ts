import type { AiStep, AiUnits, Cost, Issue, Model, Status } from './types'

// AI Units: a unitless score of how much AI work Squadron's agents spent on an issue. It is a
// proxy for comparing issues and following trends, not a bill.
//
//   units = (sum of the agent steps' units) × the multiplier of the issue's model directive
//
// Steps come from the issue's status label history: Squadron adds `status:refinement`,
// `status:in-progress`, `status:review`, or `status:testing` when the matching agent step starts.
// Each In Progress after the first one is a fix round (after a failed review or test).

export const STEP_UNITS: Record<AiStep, number> = { refinement: 1, coding: 4, review: 2, testing: 3 }
export const TIER_MULTIPLIER: Record<Cost, number> = { low: 1, medium: 2, high: 4 }
/** No model directive: Copilot's default model, counted as medium cost. */
export const DEFAULT_MULTIPLIER = TIER_MULTIPLIER.medium

export const STEP_META: Record<AiStep, { title: string }> = {
  refinement: { title: 'Refinement' },
  coding: { title: 'Coding' },
  review: { title: 'Review' },
  testing: { title: 'Testing' },
}
export const AI_STEPS: AiStep[] = ['refinement', 'coding', 'review', 'testing']

const STEP_OF: Partial<Record<Status, AiStep>> = {
  refinement: 'refinement',
  'in-progress': 'coding',
  review: 'review',
  testing: 'testing',
}

/** A status label added to an issue, from its label events. */
export interface StatusAdded {
  status: Status
  at: number
}

/**
 * The AI Units of an issue from its status label history. Null when no agent step is known,
 * except for a done issue: it gets units (possibly 0, when its history is no longer available)
 * so that they are kept instead of being computed at every sync.
 */
export function computeAiUnits(history: StatusAdded[], issue: Pick<Issue, 'status' | 'model'>, models: Model[]): AiUnits | null {
  const final = issue.status === 'done'
  let codings = 0
  const steps = [...history]
    .sort((a, b) => a.at - b.at)
    .flatMap(({ status, at }) => {
      const step = STEP_OF[status]
      if (!step) return []
      const fix = step === 'coding' && codings++ > 0
      return [{ step, at, units: STEP_UNITS[step], fix }]
    })
  if (!steps.length && !final) return null
  const model = models.find((m) => m.id === issue.model) ?? null
  const multiplier = model ? TIER_MULTIPLIER[model.cost] : DEFAULT_MULTIPLIER
  const base = steps.reduce((sum, s) => sum + s.units, 0)
  return {
    steps,
    base,
    model: model?.id ?? null,
    tier: model?.cost ?? null,
    multiplier,
    total: base * multiplier,
    fixRounds: steps.filter((s) => s.fix).length,
    final,
  }
}

/**
 * The units to keep for an issue after a sync: the stored ones while it stays done (computed
 * once), otherwise computed again from the label history.
 */
export function aiUnitsAfterSync(
  issue: Pick<Issue, 'status' | 'model'>,
  previous: Pick<Issue, 'status' | 'aiUnits'> | undefined,
  history: StatusAdded[],
  models: Model[],
): AiUnits | null {
  if (issue.status === 'done' && previous?.status === 'done' && previous.aiUnits?.final) return previous.aiUnits
  return computeAiUnits(history, issue, models)
}

/** Units of one step once the model multiplier applies. */
export const stepTotal = (units: AiUnits, step: AiUnits['steps'][number]) => step.units * units.multiplier

/** Midnight on the 1st of the current month, local time. */
export const startOfMonth = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), 1).getTime()

/** AI Units of the agent steps started at or after `since`. */
export function unitsSince(issues: Pick<Issue, 'aiUnits'>[], since: number) {
  let total = 0
  for (const issue of issues) {
    if (!issue.aiUnits) continue
    for (const step of issue.aiUnits.steps) if (step.at >= since) total += stepTotal(issue.aiUnits, step)
  }
  return total
}

/** "1 fix round", "2 fix rounds". */
export const fixRoundsText = (n: number) => `${n} fix ${n === 1 ? 'round' : 'rounds'}`
