// @dreamer/persona — distill a real person into a PersonaRecord, instantiate it as
// a human-like role-play agent, and measure realness on three axes. The LLM calls
// (interview, extraction, answer generation, dialogue) are the caller's job — this
// package owns the schema, the prompt templates, and the deterministic scoring/gates.

export * from './schema.js';
export { assessRealnessReadiness, spineGroundedness, type ReadinessReport } from './readiness.js';
export {
  auditLeakage,
  splitHeldOut,
  auditHeldOutLeakage,
  type Leak,
  type LeakageReport,
} from './leakage.js';
export { voiceFidelity, voiceDistance, type VoiceFidelity } from './voice.js';
export {
  lintAiTells,
  aiTellRate,
  passesAiTellGate,
  detectRepetitionTells,
  type AiTellCategory,
  type AiTellHit,
  type AiTellResult,
  type RepetitionResult,
} from './aiTellLinter.js';
export {
  buildRoleplaySystemPrompt,
  renderReinjection,
  selectVoiceSamples,
  type RoleplayOptions,
} from './roleplay.js';
export {
  INTERVIEW_DIMENSIONS,
  buildDistillInterviewerPrompt,
  buildExtractionPrompt,
  buildAnchoredQuestionsPrompt,
  type DistillInterviewOptions,
  type ExtractionOptions,
} from './distill.js';
export * from './eval.js';
export {
  heldOutSplit,
  routeRejection,
  shouldStop,
  type Rejection,
  type RejectionLayer,
  type RouteAction,
  type RouteResult,
  type Round,
} from './iterate.js';
export {
  buildMemoryChunks,
  retrieveMemory,
  precomputeChunkEmbeddings,
  renderGroundingBlock,
  buildTurnContext,
  detectProbeHits,
  groundingRate,
  cosineSimilarity,
  lexicalSimilarity,
  type TurnOptions,
  type MemoryChunk,
  type Embedder,
  type BatchEmbedder,
  type ChunkLayer,
  type RetrieveOptions,
  type RetrievedChunk,
} from './rag.js';
