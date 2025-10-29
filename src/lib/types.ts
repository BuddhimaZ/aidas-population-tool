// Global domain types & bulk operation row shapes

export const APPROVED_PROVIDER_IDENTIFIERS = [
    'anthropic', 'assemblyai', 'async', 'aws_bedrock', 'aws_nova_sonic', 'aws_polly', 'aws_transcribe', 'azure', 'cartesia', 'cerebras', 'deepgram', 'deepgram_flux', 'deepseek', 'elevenlabs', 'fal', 'fireworksai', 'fishaudio', 'gemini_multimodel_live', 'gladia', 'google', 'google_gemini', 'google_vertexai', 'grok', 'groq', 'inworld', 'lmnt', 'minimax', 'neuphonic', 'nvidia_nim', 'nvidia_riva', 'ollama', 'openai', 'openai_realtime', 'openai_realtime_beta', 'openpipe', 'openrouter', 'perplexity', 'piper', 'playht', 'qwen', 'rime', 'sarvamai', 'sambanova', 'soniox', 'speechmatics', 'togetherai', 'ultravox', 'whisper', 'xtts'
] as const

export type ApprovedProviderIdentifier = typeof APPROVED_PROVIDER_IDENTIFIERS[number]

export interface PopulationProvider {
    _id: string
    // canonical machine identifier
    name: ApprovedProviderIdentifier
    // human friendly display name
    display_name: string
    // optional icon URL or identifier
    icon?: string
    api_key: string
    // services this provider supports
    supported_services: PopulationModelType[]
    __v?: number
}

export type PopulationModelType = 'stt' | 'tts' | 'llm' | 'sts'

export interface PopulationModel {
    _id: string
    provider: string // provider objectId
    name: string
    type: PopulationModelType
    __v?: number
}

export interface PopulationVoice {
    _id: string
    supported_models: string[]
    name: string
    value: string
    is_active: boolean
    __v?: number
}

export interface ApiErrorShape { message: string }

export interface BulkModelInputRow {
    tempId: string
    name: string
    type: PopulationModelType
    include: boolean
    status?: 'pending' | 'success' | 'error'
    errorMessage?: string
}

export interface BulkVoiceInputRow {
    tempId: string
    name: string
    value: string
    is_active?: boolean
    include: boolean
    status?: 'pending' | 'success' | 'error'
    errorMessage?: string
}

export interface BulkVoiceInputRowWithModels extends BulkVoiceInputRow {
    supportedModelIds: string[]
}

export const isApprovedProvider = (val: string): val is ApprovedProviderIdentifier =>
    (APPROVED_PROVIDER_IDENTIFIERS as readonly string[]).includes(val)

export const slugifyVoiceValue = (name: string) =>
    name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
