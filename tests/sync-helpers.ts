import type { AppData, Day } from '../src/domain/types.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { createWorkout } from '../src/workout/machine.ts'
import { at } from './fixtures.ts'

/** Розпочати тренування (незавершене) у день `day`. */
export const startWorkoutFixture = (d: AppData, day: Day): AppData => ({ ...d, active: createWorkout('fx-active', buildPlan(d, 'upper', 'full', day), 10, at(day)) })
