import type { AppData, Settings } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'

export const SCHEMA_VERSION = 3

export const defaultSettings = (): Settings => ({
  trainingDays: [...CONFIG.schedule.trainingDays], sound: true, volume: 0.7, vibration: true, wakeLock: true,
  warmupSec: CONFIG.timing.warmupSec, prepSec: CONFIG.timing.prepSec,
  restCompoundSec: CONFIG.rest.compound, restIsolationSec: CONFIG.rest.isolation, restHoldSec: CONFIG.rest.hold,
})

/** Порожній профіль: жодних вигаданих показників, резинок чи максимумів. */
export const emptyData = (now = new Date()): AppData => ({
  schemaVersion: SCHEMA_VERSION, revision: 0, createdAt: now.toISOString(), settings: defaultSettings(),
  bands: [], calibrations: [], exercises: {}, history: [], decisions: [], active: null,
  measurements: [], photos: [], legacy: null, lastBackupAt: null,
})
