import type { BulkModelInputRow, BulkVoiceInputRow, PopulationModel, } from './types'
import { slugifyVoiceValue } from './types'

export interface ValidationIssue {
    code: string
    message: string
    rowIndex?: number
    field?: string
    severity?: 'error' | 'warn'
}

export interface ValidateBulkModelsOptions {
    existingNames?: string[] // names already persisted (case-insensitive compare)
}

export const validateBulkModels = (rows: BulkModelInputRow[], opts?: ValidateBulkModelsOptions): ValidationIssue[] => {
    const issues: ValidationIssue[] = []
    const seen = new Set<string>()
    const existing = new Set((opts?.existingNames || []).map(n => n.toLowerCase()))

    rows.forEach((r, idx) => {
        if (!r.include) return
        if (!r.name.trim()) issues.push({ code: 'MODEL_NAME_EMPTY', message: 'Model name required', rowIndex: idx, field: 'name' })
        if (!r.type) issues.push({ code: 'MODEL_TYPE_EMPTY', message: 'Model type required', rowIndex: idx, field: 'type' })
        const key = r.name.toLowerCase()
        if (seen.has(key)) issues.push({ code: 'MODEL_NAME_DUP_BATCH', message: 'Duplicate name in batch', rowIndex: idx, field: 'name' })
        if (existing.has(key)) issues.push({ code: 'MODEL_NAME_EXISTS', message: 'Name already exists', rowIndex: idx, field: 'name', severity: 'warn' })
        seen.add(key)
    })
    return issues
}

export interface ValidateBulkVoicesOptions { existingNames?: string[]; existingValues?: string[] }
export const validateBulkVoices = (rows: BulkVoiceInputRow[], opts?: ValidateBulkVoicesOptions): ValidationIssue[] => {
    const issues: ValidationIssue[] = []
    const seenName = new Set<string>()
    const seenValue = new Set<string>()
    const existingNames = new Set((opts?.existingNames || []).map(n => n.toLowerCase()))
    const existingValues = new Set((opts?.existingValues || []).map(v => v.toLowerCase()))

    rows.forEach((r, idx) => {
        if (!r.include) return
        if (!r.name.trim()) issues.push({ code: 'VOICE_NAME_EMPTY', message: 'Voice name required', rowIndex: idx, field: 'name' })
        if (!r.value.trim()) issues.push({ code: 'VOICE_VALUE_EMPTY', message: 'Voice value required', rowIndex: idx, field: 'value' })
        const nameKey = r.name.toLowerCase()
        const valueKey = r.value.toLowerCase()
        if (seenName.has(nameKey)) issues.push({ code: 'VOICE_NAME_DUP_BATCH', message: 'Duplicate name in batch', rowIndex: idx, field: 'name' })
        if (seenValue.has(valueKey)) issues.push({ code: 'VOICE_VALUE_DUP_BATCH', message: 'Duplicate value in batch', rowIndex: idx, field: 'value' })
        if (existingNames.has(nameKey)) issues.push({ code: 'VOICE_NAME_EXISTS', message: 'Name already exists', rowIndex: idx, field: 'name', severity: 'warn' })
        if (existingValues.has(valueKey)) issues.push({ code: 'VOICE_VALUE_EXISTS', message: 'Value already exists', rowIndex: idx, field: 'value', severity: 'warn' })
        seenName.add(nameKey)
        seenValue.add(valueKey)
    })
    return issues
}

export const autoFillVoiceValue = (row: BulkVoiceInputRow): BulkVoiceInputRow => {
    if (!row.value.trim() && row.name.trim()) {
        return { ...row, value: slugifyVoiceValue(row.name) }
    }
    return row
}

export const filterTtsStsModels = (models: PopulationModel[]): PopulationModel[] =>
    models.filter(m => m.type === 'tts' || m.type === 'sts')

export const detectModelProviderMismatch = (models: PopulationModel[]): boolean => {
    if (models.length <= 1) return false
    const first = models[0].provider
    return models.some(m => m.provider !== first)
}

export const validateVoiceSupportedModels = (models: PopulationModel[]): ValidationIssue[] => {
    const issues: ValidationIssue[] = []
    if (!models.length) issues.push({ code: 'VOICE_MODELS_EMPTY', message: 'At least one model required' })
    if (detectModelProviderMismatch(models)) issues.push({ code: 'VOICE_MODELS_PROVIDER_MISMATCH', message: 'All models must share the same provider' })
    if (models.some(m => !(m.type === 'tts' || m.type === 'sts'))) issues.push({ code: 'VOICE_MODELS_TYPE_INVALID', message: 'Only TTS or STS models allowed' })
    return issues
}

export const summarizeIssues = (issues: ValidationIssue[]): { errors: number; warnings: number } => {
    let errors = 0
    let warnings = 0
    for (const i of issues) {
        if (i.severity === 'warn') warnings++
        else errors++
    }
    return { errors, warnings }
}
