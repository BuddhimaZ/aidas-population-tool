import api from './client'
import type {
    PopulationProvider,
    PopulationModel,
    PopulationVoice,
    PopulationModelType,
    ApiErrorShape
} from '../lib/types'

// Helper for consistent error extraction
// Accept unknown and interrogate structure safely.
// Axios error shape subset we care about.
interface MaybeAxiosError {
    response?: { data?: { message?: string } }
    message?: string
}
const extractError = (e: unknown): ApiErrorShape => {
    const err = e as MaybeAxiosError | undefined
    if (err?.response?.data?.message) return { message: err.response.data.message }
    if (err?.message) return { message: err.message }
    return { message: 'Unknown error' }
}

// Providers
export const listProviders = async (): Promise<PopulationProvider[]> => {
    const { data } = await api.get('/population-providers')
    // Defensive normalization: handle envelope or raw array
    const arrays: unknown[] = []
    if (Array.isArray(data)) arrays.push(data)
    if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>
        if (Array.isArray(obj.providers)) arrays.push(obj.providers)
        if (Array.isArray(obj.data)) arrays.push(obj.data)
    }
    const first = arrays.find(a => Array.isArray(a)) as unknown[] | undefined
    if (!first) return []
    return first.map(normalizeProvider).filter((p): p is PopulationProvider => !!p)
}
export const createProvider = async (body: Pick<PopulationProvider, 'name' | 'api_key' | 'display_name' | 'icon' | 'supported_services'>) => {
    try {
        const payload = { ...body }
        const { data } = await api.post('/population-providers', payload)
        return normalizeProvider(data) ?? data as PopulationProvider
    } catch (e) { throw extractError(e) }
}
export const updateProvider = async (id: string, body: Partial<Pick<PopulationProvider, 'name' | 'api_key' | 'display_name' | 'icon' | 'supported_services'>>) => {
    try {
        const { data } = await api.put(`/population-providers/${id}`, body)
        return normalizeProvider(data) ?? data as PopulationProvider
    } catch (e) { throw extractError(e) }
}
export const deleteProvider = async (id: string) => {
    try {
        const { data } = await api.delete(`/population-providers/${id}`)
        return data as { message: string }
    } catch (e) { throw extractError(e) }
}

// Provider normalization: backend may omit optional fields or use different ordering
function normalizeProvider(raw: unknown): PopulationProvider | null {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>
    const _id = typeof r._id === 'string' ? r._id : null
    const name = typeof r.name === 'string' ? r.name : null
    const display_name = typeof r.display_name === 'string' ? r.display_name : (name ?? '')
    const icon = typeof r.icon === 'string' ? r.icon : undefined
    const api_key = typeof r.api_key === 'string' ? r.api_key : ''
    let supported_services: string[] = []
    if (Array.isArray(r.supported_services)) {
        supported_services = r.supported_services.filter(s => typeof s === 'string') as string[]
    }
    if (_id && name) {
        return { _id, name: name as PopulationProvider['name'], display_name, icon, api_key, supported_services: supported_services as PopulationProvider['supported_services'] }
    }
    return null
}

// Models
export interface ListModelsParams { type?: PopulationModelType }
export const listModels = async (params?: ListModelsParams): Promise<PopulationModel[]> => {
    const { data } = await api.get('/population-models', { params })
    // Normalize a variety of possible shapes:
    // 1) Array of already-normalized PopulationModel
    // 2) Envelope objects like { models: [...] } or { data: [...] }
    // 3) Backend raw objects with nested provider object and 'model' field instead of 'name'
    const candidates: unknown[] = []
    if (Array.isArray(data)) candidates.push(data)
    if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>
        if (Array.isArray(obj.models)) candidates.push(obj.models)
        if (Array.isArray(obj.data)) candidates.push(obj.data)
    }

    const firstArr = candidates.find(a => Array.isArray(a)) as unknown[] | undefined
    if (!firstArr) return []

    return firstArr.map(raw => transformRawModel(raw)).filter((m): m is PopulationModel => !!m)
}

// Transform a raw backend model record into internal PopulationModel shape.
// Backend example (inferred): { _id, provider: { _id, name, ... }, model: 'gpt-4o', type: 'llm' }
// Internal shape: { _id, provider: 'providerId', name: 'gpt-4o', type }
function transformRawModel(raw: unknown): PopulationModel | null {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>
    const _id = typeof r._id === 'string' ? r._id : null
    // name can come as r.name (already normalized) or r.model (backend field)
    const name = typeof r.name === 'string' ? r.name : (typeof r.model === 'string' ? r.model : null)
    const type = typeof r.type === 'string' ? r.type : null

    // provider could already be a string or a nested object
    let provider: string | null = null
    if (typeof r.provider === 'string') provider = r.provider
    else if (r.provider && typeof r.provider === 'object') {
        const p = r.provider as Record<string, unknown>
        if (typeof p._id === 'string') provider = p._id
    }

    if (_id && name && type && provider) {
        return { _id, name, type: type as PopulationModelType, provider }
    }
    return null
}

export const createModel = async (body: Pick<PopulationModel, 'provider' | 'name' | 'type'>) => {
    try {
        // Backend likely expects field 'model' instead of 'name'. Send both defensively.
        const payload: Record<string, unknown> = { provider: body.provider, type: body.type, model: body.name, name: body.name }
        const { data } = await api.post('/population-models', payload)
        return transformRawModel(data) ?? data as PopulationModel
    } catch (e) { throw extractError(e) }
}
export const updateModel = async (id: string, body: Partial<Pick<PopulationModel, 'name' | 'type' | 'provider'>>) => {
    try {
        const payload: Record<string, unknown> = { ...body }
        if (body.name && !payload.model) payload.model = body.name
        const { data } = await api.put(`/population-models/${id}`, payload)
        return transformRawModel(data) ?? data as PopulationModel
    } catch (e) { throw extractError(e) }
}
export const deleteModel = async (id: string) => {
    try {
        const { data } = await api.delete(`/population-models/${id}`)
        return data as { message: string }
    } catch (e) { throw extractError(e) }
}

// Voices
export interface ListVoicesParams { is_active?: boolean }
export const listVoices = async (params?: ListVoicesParams): Promise<PopulationVoice[]> => {
    const { data } = await api.get('/population-voices', { params })
    const arrays: unknown[] = []
    if (Array.isArray(data)) arrays.push(data)
    if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>
        if (Array.isArray(obj.voices)) arrays.push(obj.voices)
        if (Array.isArray(obj.data)) arrays.push(obj.data)
    }
    const first = arrays.find(a => Array.isArray(a)) as unknown[] | undefined
    if (!first) return []
    return first.map(transformRawVoice).filter((v): v is PopulationVoice => !!v)
}
export const createVoice = async (body: Pick<PopulationVoice, 'supported_models' | 'name' | 'value' | 'is_active'>) => {
    try {
        // Ensure we only send model id strings
        const payload = { ...body, supported_models: body.supported_models }
        const { data } = await api.post('/population-voices', payload)
        return transformRawVoice(data) ?? data as PopulationVoice
    } catch (e) { throw extractError(e) }
}
export const updateVoice = async (id: string, body: Partial<Pick<PopulationVoice, 'supported_models' | 'name' | 'value' | 'is_active'>>) => {
    try {
        const payload = { ...body }
        const { data } = await api.put(`/population-voices/${id}`, payload)
        return transformRawVoice(data) ?? data as PopulationVoice
    } catch (e) { throw extractError(e) }
}
export const deleteVoice = async (id: string) => {
    try {
        const { data } = await api.delete(`/population-voices/${id}`)
        return data as { message: string }
    } catch (e) { throw extractError(e) }
}

// Voice transformer: backend may return supported_models as array of model objects
// We flatten to array of model id strings only.
function transformRawVoice(raw: unknown): PopulationVoice | null {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>
    const _id = typeof r._id === 'string' ? r._id : null
    const name = typeof r.name === 'string' ? r.name : null
    const value = typeof r.value === 'string' ? r.value : null
    const is_active = typeof r.is_active === 'boolean' ? r.is_active : (r.is_active === undefined ? true : null)
    let supported_models: string[] | null = null
    if (Array.isArray(r.supported_models)) {
        supported_models = r.supported_models.map(entry => {
            if (typeof entry === 'string') return entry
            if (entry && typeof entry === 'object') {
                const rec = entry as Record<string, unknown>
                if (typeof rec._id === 'string') return rec._id
            }
            return ''
        }).filter(Boolean)
    }
    if (_id && name && value && supported_models) {
        return { _id, name, value, supported_models, is_active: !!is_active }
    }
    return null
}
