import type { Application, PersonalDetails } from './registration'
import { RTU_PROGRAM_CODE, RTU_PROGRAM_NAME } from './registrationValidation'

export function recordedText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

export function registeredFullName(personal?: PersonalDetails) {
  return [personal?.firstName, personal?.middleName, personal?.lastName, personal?.suffix]
    .map(recordedText).filter(Boolean).join(' ')
}

export function registeredProgram(evidence?: Application['original']) {
  const manualCode = recordedText(evidence?.programCode)?.trim().toUpperCase()
  const legacyCode = recordedText(evidence?.programField)?.trim().split(/[\s:]/, 1)[0].toUpperCase()
  return (manualCode ?? legacyCode) === RTU_PROGRAM_CODE ? RTU_PROGRAM_NAME : undefined
}
