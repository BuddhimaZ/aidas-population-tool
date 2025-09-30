import axios from 'axios'

// Environment-based configuration
// Base host (protocol + host + optional base path). Examples:
//   VITE_INTERNAL_API_BASE_URL=https://internal.example.com/internal
//   VITE_INTERNAL_API_BASE_URL=https://internal.example.com
// If provided, any request starting with '/' will be rewritten to `${BASE}${originalPath}`.
// Fallback behaviour: if not set, original relative/absolute URLs pass through (legacy local proxy /internal etc.).
const rawBase = (import.meta.env.VITE_INTERNAL_API_BASE_URL || import.meta.env.VITE_API_BASE_URL) as string | undefined
const baseHost = rawBase ? rawBase.replace(/\/$/, '') : undefined

// Basic auth (username:password) -> Authorization: Basic <b64>
const basicAuthRaw = import.meta.env.VITE_INTERNAL_BASIC_AUTH as string | undefined
let basicAuthHeader: string | undefined
if (basicAuthRaw?.includes(':')) {
    try { basicAuthHeader = `Basic ${btoa(basicAuthRaw)}` } catch { /* no-op in non-browser */ }
}

// Optional legacy bearer token override mechanism
let adminToken: string | null = null
export const setAdminAuthToken = (token: string | null) => { adminToken = token }

const api = axios.create({
    // We intentionally do not rely on baseURL when callers use leading-slash paths,
    // because axios treats those as absolute (relative to current origin) and ignores baseURL.
    // Instead we rewrite in the request interceptor when baseHost is set.
    baseURL: baseHost, // still helpful if callers use non-leading-slash in the future
    headers: { 'Content-Type': 'application/json' }
})

api.interceptors.request.use((config) => {
    // Auth header
    const setAuth = (value: string) => {
        type MutableHeaders = typeof config.headers & { set?: (k: string, v: string) => void }
        const h = config.headers as MutableHeaders
        if (typeof h?.set === 'function') h.set('Authorization', value)
        else (config.headers as Record<string, string>).Authorization = value
    }
    if (basicAuthHeader) setAuth(basicAuthHeader)
    else if (adminToken) setAuth(`Bearer ${adminToken}`)

    // URL rewrite: if consumer passed '/population-providers' and we have a base host, compose full URL.
    if (baseHost && config.url && config.url.startsWith('/')) {
        config.url = baseHost + config.url // safe: baseHost trimmed of trailing slash
    }

    return config
})

export default api
