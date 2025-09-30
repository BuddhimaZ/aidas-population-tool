# Internal Population Routes Documentation

This document describes the `/internal/population-*` routes exposed by the backend for managing Population Providers, Population Models, and Population Voices. It is intended for the internal frontend team to build an administrative UI for populating and maintaining voice/model/provider metadata.

## Conceptual Overview

There are three hierarchical resource types:

1. Population Provider
   - Represents an external vendor or source of AI / Speech models (e.g., OpenAI, Azure, ElevenLabs, etc.).
   - Holds the API key used to access that provider's models.
   - Internally we treat the `name` as a provider IDENTIFIER (not a free-form display name). The UI MUST restrict selection to one of the approved identifiers listed below in [Approved Provider Identifiers](#approved-provider-identifiers).
2. Population Model
   - A concrete STT / TTS / LLM / STS model offered by a specific Provider.
   - Linked to exactly one Provider.
   - Typed via `type` field: one of `stt`, `tts`, `llm`, `sts`.
3. Population Voice
   - A voice option that can be used with one or more TTS or STS models (all referenced models must share the same Provider; each model must be of type `tts` or `sts`).
   - References an array of supported Population Models (TTS and/or STS only) which must all belong to the same Provider.

### Relationship Diagram

```
PopulationProvider (1) ── (N) PopulationModel (tts|sts) ── (N) PopulationVoice
                                  │                         ▲
                                  ├── (models of type stt/llm not referenced by voices)
                                  └── (llm/stt models usable elsewhere)
```

Notes:

- A `PopulationVoice` can reference multiple `PopulationModel` documents, validated so that:
  - All referenced models exist.
  - All referenced models share the same `provider`.
  - All referenced models have `type` in `['tts','sts']`.
- When updating a voice, the same validation applies.

## Approved Provider Identifiers

(Frontend must present these as a fixed dropdown; do not allow arbitrary text entry.)

```
anthropic
assemblyai
async
aws_bedrock
aws_nova_sonic
aws_polly
aws_transcribe
azure
cartesia
cerebras
deepgram
deepseek
elevenlabs
fal
fireworksai
fishaudio
gemini_multimodel_live
gladia
google
google_gemini
google_vertexai
grok
groq
inworld
lmnt
minimax
neuphonic
nvidia_nim
nvidia_riva
ollama
openai
openai_realtime
openai_realtime_beta
openpipe
openrouter
perplexity
piper
playht
qwen
rime
sarvamai
sambanova
soniox
speechmatics
togetherai
ultravox
whisper
xtts
```

If a future provider is needed, coordinate with backend to add it to this canonical list (and possibly apply server-side validation if we decide to lock it down).

## Authentication & Access

All routes in `internal.js` are protected by the `checkAdminAuth` middleware. The frontend must include appropriate admin authentication (e.g., JWT) headers; otherwise requests will be rejected prior to controller execution.

## Common Error Response Shape

Errors consistently return JSON:

```
{ "message": "<human readable error>" }
```

Status codes:

- 400: Validation / bad input
- 404: Resource not found (on GET/PUT/DELETE with id)
- 500: Unexpected server error

## Frontend Internal Tool Requirements (Bulk Operations)

The internal UI MUST support efficient bulk management to streamline onboarding large provider model sets and associated voices. Below are the requirements and recommended interaction patterns.

### Bulk Model Insertion (Same Provider)

- User selects a single Provider (dropdown restricted to approved identifiers + existing provider instances).
- User can paste or upload (CSV / JSON textarea) a list of models.
- Each model row fields: `name` (string), `type` (enum: stt|tts|llm|sts), optional include toggle.
- Validation before submit:
  - All rows must have non-empty `name`, selected `type`.
  - No duplicate names within the batch (warn & highlight duplicates; allow user to edit).
  - Provider is locked during batch composition.
- Submission strategy:
  - Either (a) sequential POST `/internal/population-models` per row with progress UI & retry, or (b) future bulk endpoint (not yet implemented). For now implement sequential with concurrency limit (e.g., 3-5 parallel to improve UX while not overloading backend).
  - Collect successes & failures; allow retry of failed subset.
- Post-success: refresh model list filtered by provider; optionally show summary (X created, Y failed).

### Bulk Voice Insertion (Same Model Set)

- User first selects one Provider.
- UI fetches all TTS/STS models for that provider; user can multi-select a subset (these become the reference model set for resulting voices, OR per-voice customizable subset—see below).
- Two supported modes:
  1. Shared Model Set Mode (simpler): All new voices share the same chosen set of supported models.
  2. Per-Voice Model Subset Mode (advanced): Table with each voice row allowing override (checkbox matrix of models). Start with Mode 1 for MVP unless variance required.
- Voice batch input per row: `name`, `value`, optional `is_active` (default true). Auto-generate `value` slug from name (lowercase + underscores) with ability to edit.
- Validation:
  - At least one model selected globally (Mode 1) or per row (Mode 2).
  - No duplicate `name` or `value` within batch; highlight collisions with existing voices (pre-fetch voices for provider & compare case-insensitively).
- Submission: sequential or limited parallel POST `/internal/population-voices` requests, similar retry mechanism.
- On any voice creation error referencing models from different providers (should not happen if UI enforces provider consistency), surface as internal bug.

### Bulk Edit (Models & Voices)

- Multi-select in table (checkbox per row + header select all).
- Editable fields inline or via side panel:
  - Models: `name`, `type` (with warning if changing type could affect voice references), potential future `is_active` toggle (once implemented).
  - Voices: `name`, `value`, `is_active`, supported model set (with provider filter re-applied; editing provider not allowed indirectly—must remain consistent).
- Apply Changes action triggers sequential PUT requests per item; show per-item status.
- Optimistic UI allowed but revert on failure.

### Bulk Delete

- Multi-select rows; show confirmation dialog summarizing counts.
- Pre-delete dependency check recommendations:
  - For Models: detect if any selected TTS/STS models are referenced by voices. UI should block delete or require explicit “Force (will leave stale voice references)” acknowledgement (prefer block).
  - For Voices: straightforward delete.
- Execute sequential DELETE requests (progress & failure list).

### Error Handling Patterns

- Aggregate result panel with tabs: Success | Failed.
- Per failed item: show HTTP status + message (`message` field) + Retry button.
- Network or 5xx errors: exponential backoff retry (3 attempts) before marking failed.

### Performance & UX

- Paginate tables (client virtualization for >500 rows) to keep UI responsive.
- Debounce search inputs (250ms) for filtering by name / type / provider.
- Provide a “Dry Run” mode (client-side validation only) before bulk submit to surface duplicates/conflicts early.

### Audit & Traceability (Optional Enhancements)

- Capture user + timestamp for bulk operations (frontend can log to an internal analytics endpoint).
- Present a downloadable CSV summary after bulk operations.

### Suggested Data Shapes for Bulk Inputs (Frontend Side)

```
// Bulk model input
interface BulkModelInputRow {
  tempId: string;               // UI generated
  name: string;
  type: 'stt' | 'tts' | 'llm' | 'sts';
  include: boolean;             // row-level toggle
  status?: 'pending' | 'success' | 'error';
  errorMessage?: string;
}

// Bulk voice input (shared model set mode)
interface BulkVoiceInputRow {
  tempId: string;
  name: string;
  value: string;                 // derived slug or manually edited
  is_active?: boolean;           // default true
  include: boolean;
  status?: 'pending' | 'success' | 'error';
  errorMessage?: string;
}

// Per-voice model subset extension (mode 2)
interface BulkVoiceInputRowWithModels extends BulkVoiceInputRow {
  supportedModelIds: string[];   // subset override
}
```

### Concurrency Recommendation

- Cap concurrent network operations to 5 (configurable) to balance throughput and backend load.
- Queue remaining items; update progress bar (completed / total).

### Retry Workflow

1. Initial pass attempts all included rows.
2. Failed rows remain selected; user can adjust fields.
3. Retry button resubmits only failed subset.

### Accessibility & Usability

- Keyboard navigation for grid editing (arrow keys, Enter to edit, Esc to cancel).
- Clear error badges on rows with tooltip containing backend `message`.
- Confirmation modals with plain-language summaries (e.g., “Delete 12 models and 3 voices?”).

## Population Provider

### Mongoose Schema

```
PopulationProvider: {
  name:     String (required, trimmed)  // identifier from approved list
  api_key:  String (required, trimmed)
}
```

### Routes

| Method | Path                               | Description               |
| ------ | ---------------------------------- | ------------------------- |
| POST   | /internal/population-providers     | Create provider           |
| GET    | /internal/population-providers     | List all providers        |
| GET    | /internal/population-providers/:id | Get provider by id        |
| PUT    | /internal/population-providers/:id | Update provider (partial) |
| DELETE | /internal/population-providers/:id | Delete provider           |

### Create Provider

Request Body:

```
{
  "name": "azure",            // must be one of approved identifiers
  "api_key": "<secret>"
}
```

Responses:

- 201: Provider JSON
- 400: Missing name or api_key

### Update Provider

Partial updates allowed. Validation forbids empty strings. UI MUST preserve identifier semantics—renaming between approved identifiers is allowed only if representing the same underlying vendor (use caution; may affect existing models referencing this provider).

```
PUT /internal/population-providers/:id
{
  "name": "azure",  // keep or change to another approved value
  "api_key": "<rotated-key>"
}
```

### Delete Provider

- 200 on success `{ message: "Population provider deleted successfully" }`
- 404 if id not found

(There is no cascade delete logic shown; deleting a provider that still has models may cause downstream issues—frontend should warn / enforce constraints before deletion.)

## Population Model

### Mongoose Schema

```
PopulationModel: {
  provider: ObjectId (ref PopulationProvider, required)
  name:     String (required, trimmed)  // internal model identifier or displayable label
  type:     String (enum: ["stt", "tts", "llm", "sts"])
}
```

### Routes

| Method | Path                            | Description                      |
| ------ | ------------------------------- | -------------------------------- |
| POST   | /internal/population-models     | Create model                     |
| GET    | /internal/population-models     | List models (optional filtering) |
| GET    | /internal/population-models/:id | Get model by id                  |
| PUT    | /internal/population-models/:id | Update model                     |
| DELETE | /internal/population-models/:id | Delete model                     |

### Create Model

Request Body:

```
{
  "provider": "<providerObjectId>",
  "name": "azure_tts_neural_v1",
  "type": "tts" // or "stt", "llm", "sts"
}
```

Validation:

- All three fields required.
- `type` must be one of: `stt`, `tts`, `llm`, `sts`.

### List Models

Query Params:

- `type` (optional) filter by `stt|tts|llm|sts` (other values ignored)
- `is_active` (present in controller filter code but NOT actually in schema) — currently ineffective.

Example: `/internal/population-models?type=tts`

### Update Model

Partial update:

```
PUT /internal/population-models/:id
{
  "name": "azure_tts_neural_v2",
  "type": "tts"
}
```

Validation same as create (cannot set invalid type; name cannot be empty string). Provider change is not explicitly forbidden.

### Delete Model

- 200 success `{ message: "Population model deleted successfully" }`
- 404 if not found

Caution: Deleting a TTS/STS model referenced by a PopulationVoice will not automatically update that voice. UI should prevent deletion if referenced.

## Population Voice

### Mongoose Schema

```
PopulationVoice: {
  supported_models: [ ObjectId (ref PopulationModel, required, TTS/STS-only, same provider) ],
  name:       String (required, trimmed),
  value:      String (required, trimmed),
  is_active:  Boolean (default: true)
}
```

Validation Hooks (pre `save` and pre `findOneAndUpdate`):

1. All referenced model IDs exist.
2. All referenced models belong to the same provider.
3. All referenced models have `type` in `['tts','sts']`.
   Failure aborts operation with an error (returned as 400 by controller).

### Routes

| Method | Path                            | Description                      |
| ------ | ------------------------------- | -------------------------------- |
| POST   | /internal/population-voices     | Create voice                     |
| GET    | /internal/population-voices     | List voices (optional filtering) |
| GET    | /internal/population-voices/:id | Get voice by id                  |
| PUT    | /internal/population-voices/:id | Update voice                     |
| DELETE | /internal/population-voices/:id | Delete voice                     |

### Create Voice

Request Body:

```
{
  "supported_models": ["<ttsOrStsModelId1>", "<ttsOrStsModelId2>"],
  "name": "Alloy",
  "value": "alloy",
  "is_active": true // optional
}
```

Validation:

- `supported_models` required, non-empty array.
- `name` & `value` required.
- Model-level hooks enforce model existence/provider homogeneity/allowed type.

### List Voices

Query Params:

- `is_active` (optional) `true|false` — filters by active state.

Example: `/internal/population-voices?is_active=true`

### Update Voice

Partial update allowed:

```
PUT /internal/population-voices/:id
{
  "name": "Alloy V2",
  "supported_models": ["<ttsOrStsModelId1>"]
}
```

Validation:

- If `supported_models` provided it must be a non-empty array and pass same model-level checks.
- `name` / `value` cannot be empty strings if present.

### Delete Voice

- 200 success `{ message: "Population voice deleted successfully" }`
- 404 if not found

## Data Flow & Frontend Guidance

### Recommended Creation Order

1. Create Provider
2. Create Models linked to Provider (ensure `type=tts` or `sts` for those that will back voices)
3. Create Voices referencing one or more TTS/STS models belonging to the same Provider

### Preventing Inconsistent State

- Before deleting a Provider: confirm it has zero Models.
- Before deleting a TTS/STS Model: confirm it is not referenced in any Voice.

### Display Suggestions

- Provider List: identifier name (mask API key).
- Model List: name, type badge, provider identifier.
- Voice List: name, value, provider (inferred), supported model names (chips) with type labels, is_active toggle.

### Potential Backend Enhancements (Not yet implemented)

- Add `is_active` to PopulationModel (code references filter but schema lacks field).
- Add dependency-check endpoints (e.g., GET `/internal/population-models/:id/dependents`).
- Enforce provider identifier whitelist server-side.
- Redact `api_key` in provider GET responses (currently returns full value).

## Example Full JSON Objects

Provider:

```
{
  "_id": "665abcf0123...",
  "name": "azure",
  "api_key": "<secret>",
  "__v": 0
}
```

Model:

```
{
  "_id": "665abd00123...",
  "provider": "665abcf0123...",
  "name": "azure_tts_neural_v1",
  "type": "tts",
  "__v": 0
}
```

Voice:

```
{
  "_id": "665abe10123...",
  "supported_models": ["665abd00123..."],
  "name": "Alloy",
  "value": "alloy",
  "is_active": true,
  "__v": 0
}
```

## Request & Response Cheat Sheet

| Resource | Minimum Create Body                 | Key Validation Summary                                     |
| -------- | ----------------------------------- | ---------------------------------------------------------- | --- | --- | ------------------------ |
| Provider | { name, api_key }                   | name in approved list; api_key non-empty                   |
| Model    | { provider, name, type }            | type in stt                                                | tts | llm | sts; all fields required |
| Voice    | { supported_models[], name, value } | supported_models non-empty; same provider; models type tts | sts |

## Error Examples

```
POST /internal/population-voices
{
  "supported_models": [],
  "name": "Alloy",
  "value": "alloy"
}
=> 400 { "message": "At least one supported model is required" }
```

```
PUT /internal/population-voices/:id
{
  "supported_models": ["badId1", "badId2"]
}
=> 400 { "message": "One or more supported models do not exist" }
```

```
POST /internal/population-voices
{ "supported_models": ["ttsModel1", "ttsModel2"], "name": "Test", "value": "test" }
(where models reference different providers)
=> 400 { "message": "All supported models must belong to the same provider" }
```

```
POST /internal/population-voices
{ "supported_models": ["llmModelId"], "name": "Test", "value": "test" }
=> 400 { "message": "Voices can only support TTS or STS type models" }
```

## Versioning & File Location

File: `POPULATION_ROUTES.md` (root)
Keep this updated if backend validation or schemas change.

---

Contact backend team before exposing provider API keys in UI. Consider implementing redaction endpoints.
