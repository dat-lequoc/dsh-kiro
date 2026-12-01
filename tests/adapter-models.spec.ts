import { describe, expect, it } from 'vitest'
import { KiroAdapter } from '../src/adapter.ts'
import type { KiroConnectionOptions } from '../src/adapter.ts'
import { resolveAdapterOptions } from '../src/index.ts'

function connection(overrides: Partial<KiroConnectionOptions> = {}): KiroConnectionOptions {
  return {
    region: 'us-east-1',
    defaults: {},
    defaultContextWindow: 200_000,
    models: [
      {
        id: 'thinking',
        name: 'Thinking',
        thinking: true,
        reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        defaultReasoningEffort: 'xhigh',
        effortSchemaPath: 'output_config',
      },
      { id: 'plain', name: 'Plain', thinking: false },
    ],
    streamIdleTimeoutMs: 300_000,
    tokenExpiryBufferMs: 300_000,
    retryPolicy: {},
    ...overrides,
  } as KiroConnectionOptions
}

function adapter(options = connection(), selectModels?: (models: KiroConnectionOptions['models']) => Promise<KiroConnectionOptions['models']>): KiroAdapter {
  return new KiroAdapter({
    options: () => options,
    resolveToken: async () => ({
      accessToken: 'access', region: 'us-east-1', expiresAt: Date.now() + 60_000, authMethod: 'builder-id',
    }),
    ...selectModels === undefined ? {} : { selectModels },
  })
}

describe('Kiro model publication', () => {
  it('normalizes Schemastery’s empty optional effort array on fallback models', () => {
    expect(resolveAdapterOptions({
      models: [{ id: 'auto', thinking: false, reasoningEfforts: [] }],
    }).models).toEqual([{ id: 'auto', thinking: false }])
  })

  it('advertises each model’s live efforts and provider default', async () => {
    const reasoning = (await adapter().resolveModel('kiro', 'thinking')).reasoning
    expect(reasoning?.efforts.map(effort => effort.id)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(reasoning?.efforts.map(effort => effort.name)).toContain('xHigh')
    expect(reasoning?.defaultEffort).toBe('xhigh')
    expect((await adapter().resolveModel('kiro', 'plain')).reasoning).toMatchObject({
      efforts: [{ id: 'off' }],
      defaultEffort: 'off',
    })
  })

  it('honors an explicit provider default and publishes only enabled models', async () => {
    const instance = adapter(
      connection({ defaults: { reasoningEffort: 'medium' } }),
      async models => models.filter(model => model.id === 'thinking'),
    )
    expect((await instance.resolveModel('kiro', 'thinking')).reasoning?.defaultEffort).toBe('medium')
    await expect(instance.listModels('kiro')).resolves.toEqual([expect.objectContaining({ id: 'thinking' })])
    await expect(instance.resolveModel('kiro', 'plain')).resolves.toMatchObject({ id: 'plain' })
  })

  it('shows each model’s credit multiplier in the selector name and description', async () => {
    const instance = adapter(connection({
      models: [
        { id: 'claude-opus-5.5', name: 'Claude Opus 5.5', description: '1M context', rateMultiplier: 2, rateUnit: 'Credit' },
        { id: 'claude-haiku-5.5', name: 'Claude Haiku 5.5', rateMultiplier: 0.06 },
        { id: 'plain', name: 'Plain' },
      ],
    }))
    const models = await instance.listModels('kiro')
    expect(models[0]).toMatchObject({ name: 'Claude Opus 5.5 · 2x', description: '2x Credit rate · 1M context' })
    expect(models[1]).toMatchObject({ name: 'Claude Haiku 5.5 · 0.06x', description: '0.06x Credit rate' })
    // A model whose catalog states no multiplier keeps its plain label.
    expect(models[2]).toMatchObject({ name: 'Plain' })
    expect(models[2]?.description).toBeUndefined()
  })
})
