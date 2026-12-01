/**
 * `KiroAdapter`: the Kiro `generateAssistantResponse` operation behind the
 * harness LLM seam. The adapter is transport-only — connection facts arrive
 * through a thunk resolved once per stream call and the bearer token through a
 * per-request resolver — so the registering plugin owns validation, layering,
 * and credential policy.
 *
 * @module dsh-kiro/adapter
 */
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import type { GenerateOptions, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, ModelModality, ResolvedRetryPolicy, StreamChunk } from '@deepseek-ai/dsh-llm';
import type { ImageAttachmentRef, ImageMediaType, ImageRequestTarget } from '@deepseek-ai/dsh-attachment';
import type { RequestDefaults } from './serialize.ts';
import type { KiroToken } from './auth.ts';
/** Default maximum idle interval while an outstanding provider read is pending. */
export declare const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300000;
/** Default combined request/response context capacity for a Kiro model. */
export declare const DEFAULT_CONTEXT_WINDOW = 200000;
/** Location of Kiro's native effort field in `additionalModelRequestFields`. */
export type KiroEffortSchemaPath = 'output_config' | 'reasoning';
/**
 * The context capacity a model is reported with.
 *
 * `maxContextWindow` is a ceiling rather than a default: it lowers whatever the
 * model or the live catalog claims and never raises it, so a cap can only make
 * the harness condense earlier, never later.
 * @param declared - capacity the model or the connection default declares.
 * @param connection - resolved connection facts carrying the optional cap.
 * @returns the effective capacity for this route.
 */
export declare function contextCapacity(declared: number, connection: Pick<KiroConnectionOptions, 'maxContextWindow'>): number;
/** One model entry advertised for the Kiro route. */
export interface KiroCatalogModel {
    /** Wire model id, sent as `modelId` on every turn. */
    id: string;
    /** Selector label; defaults to {@link id}. */
    name?: string;
    /** Optional selector detail. */
    description?: string;
    /** Known combined request/response context capacity. */
    contextWindow?: number;
    /** Known provider output limit. */
    maxTokens?: number;
    /** Whether this model honors the thinking markers. */
    thinking?: boolean;
    /**
     * Request modalities this model accepts, from the catalog's own
     * `supportedInputTypes`. Absent means text only, matching the harness rule
     * that an explicit omission is negative capability: a model whose capability
     * nobody stated must not be sent images.
     */
    inputModalities?: ModelModality[];
    /** Exact effort ids advertised by this account's live model schema. */
    reasoningEfforts?: string[];
    /** Provider-selected effort for this model. */
    defaultReasoningEffort?: string;
    /** Native request-object branch that receives the selected effort. */
    effortSchemaPath?: KiroEffortSchemaPath;
    /**
     * Inclusive bounds of the `max_tokens` property this model's live schema
     * advertises. Present only when the model declares the field: the schema is
     * `additionalProperties: false`, so an output cap can be sent to this model
     * and to no other.
     */
    maxTokensBounds?: {
        minimum: number;
        maximum: number;
    };
    /**
     * Credits one request spends relative to the account's base rate, from the
     * catalog's `rateMultiplier` (for example `2` for Claude Opus 5.5, `0.06`
     * for Claude Haiku 5.5). Absent when the catalog does not state one.
     */
    rateMultiplier?: number;
    /** Unit the multiplier is counted in, from the catalog's `rateUnit` (`Credit`). */
    rateUnit?: string;
}
/**
 * Short multiplier label such as `2x` or `0.06x`, or `undefined` when the
 * catalog states none. Rounded to two decimals so float noise never shows.
 */
export declare function rateMultiplierLabel(model: Pick<KiroCatalogModel, 'rateMultiplier'>): string | undefined;
/**
 * Validated connection facts for one operation. The plugin's
 * `resolveAdapterOptions` is the one explicit resolve step producing this
 * value; the adapter trusts it and re-reads it per operation, which is what
 * makes a configuration change reach the next request without re-registration.
 */
export interface KiroConnectionOptions {
    /** Region selecting the `q.<region>.amazonaws.com` endpoint. */
    region?: string;
    /**
     * Proxy egress for every Kiro request, or `undefined` for a direct
     * connection. Kiro authorizes Claude models by request egress, so a
     * deployment whose own egress is unauthorized reaches them only through a
     * permitted proxy.
     */
    proxyUrl?: string;
    /** CodeWhisperer profile the account bills against; omitted uses the account default. */
    profileArn?: string;
    /** Request defaults applied to every call. */
    defaults: RequestDefaults;
    /** Positive context capacity used when the selected model has no exact value. */
    defaultContextWindow: number;
    /**
     * Ceiling on any model's reported context capacity. A provider that advertises
     * a very large window lets one conversation grow to match it, and every turn
     * then resends that history; a deployment that would rather compact earlier
     * caps the number here without changing which model answers.
     */
    maxContextWindow?: number;
    /** Advisory models exposed to discovery consumers; requests remain unrestricted. */
    models: readonly KiroCatalogModel[];
    /** Maximum provider idle time while one stream read is outstanding. */
    streamIdleTimeoutMs: number;
    /** Refresh the access token this long before its expiry. */
    tokenExpiryBufferMs: number;
    /** Provider-owned model-request retry policy, already resolved. */
    retryPolicy: ResolvedRetryPolicy;
}
/** Constructor options: the operation-local resolution hooks the plugin owns. */
export interface KiroAdapterOptions {
    /** Current validated connection facts; called once per operation. */
    options: () => KiroConnectionOptions;
    /**
     * Resolve a usable bearer token for one request's connection facts. The
     * snapshot is passed in rather than re-read, so a token can never be paired
     * with a different generation's endpoint or proxy.
     */
    resolveToken: (connection: KiroConnectionOptions, signal: AbortSignal) => Promise<KiroToken>;
    /** Resolve the current account catalog; failures should return configured fallback models. */
    discoverModels?: (connection: KiroConnectionOptions, signal: AbortSignal) => Promise<readonly KiroCatalogModel[]>;
    /** Return the last discovered catalog synchronously for exact-model metadata. */
    currentModels?: (connection: KiroConnectionOptions) => readonly KiroCatalogModel[] | undefined;
    /** Apply the plugin-owned enabled-model selection before publishing the catalog. */
    selectModels?: (models: readonly KiroCatalogModel[]) => Promise<readonly KiroCatalogModel[]>;
    /**
     * Reach the attachment store that owns image bytes, resolved per request so a
     * profile without it simply has no images rather than failing to load. Image
     * blocks carry a reference, never the bytes, so this is the only way to send
     * one upstream.
     */
    resolveAttachments?: () => AttachmentStore | undefined;
}
/** The attachment-store surface this adapter uses: one call, by reference. */
export interface AttachmentStore {
    readImageRequest: (ref: ImageAttachmentRef, target: ImageRequestTarget, signal?: AbortSignal) => Promise<{
        data: Uint8Array;
        mediaType: ImageMediaType;
    }>;
}
/** Select the auth-specific upstream surface Kiro accepts. */
export declare function kiroRequestEndpoint(token: KiroToken, region: string): string;
/** Add the token discriminator required by API-key and external-IdP auth. */
export declare function kiroTokenTypeHeaders(token: KiroToken): Record<string, string>;
/**
 * Recognize a Kiro HTTP 400 body that reports a context-window overflow rather
 * than an ordinary validation failure. Deliberately narrow: only Kiro's own
 * validation reason, the two message phrases its client matches, and the
 * harness's provider-neutral wording classifier. Every other 400 stays a plain
 * invalid request, because mapping all of them would make DSH compact and
 * retry turns that a smaller context cannot fix.
 * @param body - the response body text, when available.
 * @returns true when the body identifies a context-overflow rejection.
 */
export declare function isKiroContextOverflow(body?: string): boolean;
/**
 * Recognize a body that reports an exhausted account allowance rather than a
 * transient throttle. Kiro's own vocabulary is checked first, then the harness's
 * provider-neutral wording classifier.
 * @param body - the response body text, when available.
 * @returns true when the account's plan or credits are spent.
 */
export declare function isKiroQuotaExhausted(body?: string): boolean;
/**
 * Map a Kiro HTTP status and error body to a stable harness code.
 * @param status - status of a non-2xx response.
 * @param body - the response body text, when available.
 * @returns the normalized harness error code.
 */
export declare function httpErrorCode(status: number, body?: string): string;
/**
 * Derive the provider conversation id for one DSH session.
 *
 * Kiro correlates caching and diagnostics by `conversationId`, so a new random
 * id per turn presents one durable session as a stream of unrelated
 * conversations. The id is a keyed digest of the DSH session id rather than the
 * id itself: stable for the session, separate across sessions, and carrying no
 * recoverable DSH identifier upstream.
 * @param sessionId - the DSH session identity stamped on the request, if any.
 * @returns a UUID-shaped conversation id, random when no session is named.
 */
export declare function conversationIdFor(sessionId?: string): string;
/**
 * The Kiro adapter. One instance serves the whole route: the harness model
 * name is the wire `modelId`, so adding a Kiro model is configuration rather
 * than registration.
 */
export declare class KiroAdapter extends LlmAdapter {
    private readonly config;
    constructor(config: KiroAdapterOptions);
    providerInfo(provider: string): LlmProviderInfo;
    providerRetryPolicy(_provider: string): ResolvedRetryPolicy;
    listModels(provider: string): Promise<readonly LlmModelInfo[]>;
    resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo>;
    stream(options: GenerateOptions): AsyncIterable<StreamChunk>;
    private request;
}
