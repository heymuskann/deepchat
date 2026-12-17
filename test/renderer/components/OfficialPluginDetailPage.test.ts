import { describe, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { defineComponent, reactive } from 'vue'
import { flushPromises, shallowMount } from '@vue/test-utils'

vi.mock('pinia', async () => vi.importActual<typeof import('pinia')>('pinia'))

const passthrough = (name: string) =>
  defineComponent({
    name,
    template: '<div><slot /></div>'
  })

const dcSectionCardStub = defineComponent({
  name: 'DcSectionCard',
  template: '<section><slot name="actions" /><slot /></section>'
})

const buttonStub = defineComponent({
  name: 'Button',
  props: {
    disabled: { type: Boolean, default: false }
  },
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
})

const remoteSettingsStub = defineComponent({
  name: 'RemoteSettings',
  props: {
    channel: { type: String, default: '' },
    hideChannelToggle: { type: Boolean, default: false },
    hideHeader: { type: Boolean, default: false }
  },
  template:
    '<div data-testid="remote-settings" :data-channel="channel" :data-hide-toggle="String(hideChannelToggle)" :data-hide-header="String(hideHeader)"></div>'
})

const translations: Record<string, string> = {
  'chat.sidebar.remoteControlStatus.disabled': 'Remote disabled',
  'chat.sidebar.remoteControlStatus.running': 'Remote running',
  'common.back': 'Back',
  'common.disabled': 'Disabled',
  'settings.mcp.authenticate': 'Authenticate',
  'settings.mcp.authRequired': 'Authentication required',
  'settings.mcp.serverForm.credentialMemoryOnly':
    'This credential is stored in memory only and will be lost when DeepChat exits.',
  'settings.plugins.disable': 'Disable',
  'settings.plugins.enable': 'Enable',
  'settings.plugins.quarantineDescription': 'Runtime was quarantined after an unclean exit.',
  'settings.plugins.retryRuntime': 'Retry runtime',
  'settings.plugins.testRuntime': 'Test runtime',
  'settings.plugins.runtimeStates.error': 'Error',
  'settings.plugins.runtimeStates.installed': 'Installed',
  'settings.plugins.runtimeStates.quarantined': 'Quarantined',
  'settings.plugins.runtimeStates.readyOnDemand': 'Ready on demand',
  'settings.plugins.runtimeStates.running': 'Running',
  'settings.plugins.status.disabled': 'Disabled',
  'settings.plugins.status.enabled': 'Enabled',
  'settings.pluginsHub.actionResult': 'Action result',
  'settings.pluginsHub.capabilities': 'Capabilities',
  'settings.pluginsHub.cuaDescription': 'CUA localized description',
  'settings.pluginsHub.freefallDescription': 'Freefall localized description',
  'settings.plugins.runtime': 'Runtime',
  'settings.plugins.runtimeState': 'State',
  'settings.plugins.version': 'Version',
  'settings.remote.feishu.description': 'Feishu localized description',
  'settings.remote.feishu.title': 'Feishu localized title',
  'settings.remote.telegram.description': 'Telegram localized description',
  'settings.remote.telegram.title': 'Telegram localized title'
}

const defaultFeishuSettings = (remoteEnabled: boolean) => ({
  brand: 'feishu',
  appId: 'cli_a',
  appSecret: 'secret',
  verificationToken: '',
  encryptKey: '',
  remoteEnabled,
  defaultAgentId: 'feishu-bot',
  defaultWorkdir: '',
  pairedUserOpenIds: []
})

const defaultTelegramSettings = (remoteEnabled: boolean) => ({
  botToken: 'token',
  remoteEnabled,
  defaultAgentId: 'telegram-bot',
  defaultWorkdir: '',
  allowedUserIds: []
})

const findRemoteSettingsKey = (wrapper: ReturnType<typeof shallowMount>) =>
  wrapper.findComponent(remoteSettingsStub).vm.$.vnode.key

async function mountDetail(
  options: {
    activationError?: string
    authState?: string
    enabled?: boolean
    mcpServer?: {
      serverId?: string
      integrityError?: string
      lifecycleState?: string
      lastError?: string
      running?: boolean
    }
    pluginId?: string
    remoteEnabled?: boolean
    runtimeState?: 'missing' | 'installed' | 'running' | 'error'
  } = {}
) {
  vi.resetModules()
  vi.clearAllMocks()

  const pluginId = options.pluginId ?? 'com.deepchat.plugins.feishu'
  const remoteChannel = pluginId.startsWith('remote:') ? pluginId.slice('remote:'.length) : 'feishu'
  let remoteEnabled = options.remoteEnabled ?? false
  const freefall = pluginId === 'com.deepchat.plugins.freefall'
  const runtimeId = freefall ? 'freefall' : 'cua-driver'
  const pluginName = freefall
    ? 'Freefall'
    : pluginId === 'com.deepchat.plugins.cua'
      ? 'CUA Computer Use Runtime'
      : 'Feishu/Lark Integration'
  const pluginRecord = {
    id: pluginId,
    name: pluginName,
    publisher: 'DeepChat',
    version: '1.0.4',
    enabled: options.enabled ?? false,
    activationError: options.activationError,
    capabilities: ['runtime.manage'],
    runtime: options.runtimeState
      ? {
          runtimeId,
          displayName: pluginName,
          state: options.runtimeState
        }
      : undefined,
    mcpServers: options.mcpServer
      ? [
          {
            serverId: runtimeId,
            enabled: options.enabled ?? false,
            running: false,
            ...options.mcpServer
          }
        ]
      : []
  }
  const pluginClient = {
    getPlugin: vi.fn().mockResolvedValue(pluginRecord),
    enablePlugin: vi.fn().mockResolvedValue({ ok: true }),
    disablePlugin: vi.fn().mockResolvedValue({ ok: true }),
    invokeAction: vi.fn().mockResolvedValue({
      ok: true,
      status: {
        ...pluginRecord,
        mcpServers: pluginRecord.mcpServers.map((server) => ({
          ...server,
          running: false,
          lifecycleState: 'stopped',
          lastError: undefined
        }))
      }
    })
  }
  const remoteControlClient = {
    getChannelSettings: vi.fn(async () =>
      remoteChannel === 'telegram'
        ? defaultTelegramSettings(remoteEnabled)
        : defaultFeishuSettings(remoteEnabled)
    ),
    getChannelStatus: vi.fn(async () => ({
      channel: remoteChannel,
      enabled: remoteEnabled,
      state: remoteEnabled ? 'running' : 'disabled',
      bindingCount: 1,
      allowedUserCount: 1,
      lastError: null
    })),
    saveChannelSettings: vi.fn(async (_channel: string, settings: { remoteEnabled: boolean }) => {
      remoteEnabled = settings.remoteEnabled
      return settings
    })
  }
  const router = {
    push: vi.fn()
  }
  const serverName = options.mcpServer?.serverId ?? 'cua-driver'
  const mcpStore = reactive({
    serverAuthStatuses: (options.authState
      ? { [serverName]: { state: options.authState, mode: 'interactive' } }
      : {}) as Record<
      string,
      { state: string; mode?: string; authenticated?: boolean; persistent?: boolean }
    >,
    serverStatuses: {} as Record<string, boolean>,
    serverLoadingStates: {},
    startServerAuth: vi.fn().mockResolvedValue({ state: 'authenticating', authenticated: false })
  })

  vi.doMock('@api/PluginClient', () => ({
    createPluginClient: () => pluginClient
  }))
  vi.doMock('@api/RemoteControlClient', () => ({
    createRemoteControlClient: () => remoteControlClient
  }))
  const notifyRenderer = vi.fn()
  vi.doMock('@renderer-notifications/rendererNotificationPort', () => ({ notifyRenderer }))
  vi.doMock('@/stores/mcp', () => ({
    useMcpStore: () => mcpStore
  }))
  vi.doMock('vue-router', async () => {
    const actual = await vi.importActual<typeof import('vue-router')>('vue-router')
    return {
      ...actual,
      useRoute: () => ({
        params: { pluginId }
      }),
      useRouter: () => router
    }
  })
  vi.doMock('vue-i18n', () => ({
    useI18n: () => ({
      t: (key: string) => translations[key] ?? key
    })
  }))
  vi.doMock('@iconify/vue', () => ({
    Icon: defineComponent({
      name: 'Icon',
      props: {
        icon: { type: String, required: true }
      },
      template: '<span :data-icon="icon" />'
    })
  }))
  vi.doMock('../../../src/renderer/settings/components/RemoteSettings.vue', () => ({
    default: remoteSettingsStub
  }))
  vi.doMock('../../../settings/components/RemoteSettings.vue', () => ({
    default: remoteSettingsStub
  }))

  const OfficialPluginDetailPage = (await import('@/pages/plugins/OfficialPluginDetailPage.vue'))
    .default
  const wrapper = shallowMount(OfficialPluginDetailPage, {
    global: {
      plugins: [createPinia()],
      stubs: {
        DcButton: buttonStub,
        ScrollArea: passthrough('ScrollArea'),
        RemoteSettings: remoteSettingsStub,
        Alert: passthrough('Alert'),
        AlertTitle: passthrough('AlertTitle'),
        AlertDescription: passthrough('AlertDescription'),
        DcSectionCard: dcSectionCardStub
      }
    }
  })
  await flushPromises()

  return { wrapper, pluginClient, remoteControlClient, mcpStore, notifyRenderer }
}

describe('OfficialPluginDetailPage', () => {
  it.each(['com.deepchat.plugins.cua', 'com.deepchat.plugins.freefall'])(
    'can retry the quarantined runtime for %s',
    async (pluginId) => {
      const { wrapper, pluginClient } = await mountDetail({
        pluginId,
        enabled: true,
        mcpServer: {
          lifecycleState: 'quarantined',
          lastError: 'unclean exit'
        }
      })

      expect(wrapper.text()).toContain(
        pluginId.endsWith('.freefall')
          ? 'Freefall localized description'
          : 'CUA localized description'
      )
      expect(wrapper.text()).toContain('Quarantined')
      expect(wrapper.text()).toContain('Runtime was quarantined after an unclean exit.')
      expect(wrapper.find('[data-testid="runtime-test"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="runtime-retry"]').exists()).toBe(true)

      await wrapper.find('[data-testid="runtime-retry"]').trigger('click')
      await flushPromises()

      expect(pluginClient.invokeAction).toHaveBeenCalledWith({
        pluginId,
        actionId: 'runtime.retry'
      })
      expect(wrapper.find('[data-testid="runtime-retry"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="runtime-test"]').exists()).toBe(true)
    }
  )

  it('refreshes action eligibility when retry discovers an integrity block', async () => {
    const { wrapper, pluginClient } = await mountDetail({
      pluginId: 'com.deepchat.plugins.cua',
      enabled: true,
      mcpServer: { lifecycleState: 'quarantined' }
    })
    const initialPlugin = await pluginClient.getPlugin.mock.results[0].value
    pluginClient.invokeAction.mockResolvedValueOnce({
      ok: false,
      error: 'CUA runtime integrity mismatch'
    })
    pluginClient.getPlugin.mockResolvedValueOnce({
      ...initialPlugin,
      mcpServers: initialPlugin.mcpServers.map((server) => ({
        ...server,
        integrityError: 'CUA runtime integrity mismatch'
      }))
    })

    await wrapper.find('[data-testid="runtime-retry"]').trigger('click')
    await flushPromises()

    expect(pluginClient.getPlugin).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('CUA runtime integrity mismatch')
    expect(wrapper.find('[data-testid="runtime-test"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="runtime-retry"]').exists()).toBe(false)
  })

  it('signs in to a plugin MCP server and refreshes the plugin once it runs again', async () => {
    const { wrapper, pluginClient, mcpStore } = await mountDetail({
      pluginId: 'com.deepchat.plugins.fixture',
      enabled: true,
      mcpServer: { serverId: 'fixture-remote', lastError: 'HTTP 401' },
      authState: 'required'
    })
    const signedOut = await pluginClient.getPlugin.mock.results[0].value
    pluginClient.getPlugin.mockResolvedValue({
      ...signedOut,
      mcpServers: signedOut.mcpServers.map((server) => ({
        ...server,
        running: true,
        lastError: undefined
      }))
    })

    expect(wrapper.text()).toContain('Authentication required')
    await wrapper.find('[data-testid="mcp-server-authenticate"]').trigger('click')
    expect(mcpStore.startServerAuth).toHaveBeenCalledWith('fixture-remote')

    mcpStore.serverAuthStatuses['fixture-remote'] = { state: 'authenticated', authenticated: true }
    await flushPromises()
    expect(wrapper.text()).toContain('HTTP 401')

    mcpStore.serverStatuses['fixture-remote'] = true
    await flushPromises()
    expect(wrapper.text()).not.toContain('HTTP 401')
    expect(wrapper.find('[data-testid="mcp-server-authenticate"]').exists()).toBe(false)
  })

  it('says so when a plugin MCP sign-in cannot start', async () => {
    const { wrapper, mcpStore, notifyRenderer } = await mountDetail({
      pluginId: 'com.deepchat.plugins.fixture',
      enabled: true,
      mcpServer: { serverId: 'fixture-remote' },
      authState: 'required'
    })
    mcpStore.startServerAuth.mockResolvedValueOnce(null)

    await wrapper.find('[data-testid="mcp-server-authenticate"]').trigger('click')
    await flushPromises()

    expect(notifyRenderer).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', code: 'settings.mcp.authStartFailed' })
    )
  })

  it('warns when a plugin MCP sign-in is kept in memory only', async () => {
    const { wrapper, mcpStore } = await mountDetail({
      pluginId: 'com.deepchat.plugins.fixture',
      enabled: true,
      mcpServer: { serverId: 'fixture-remote' }
    })
    const memoryOnly = 'This credential is stored in memory only'
    mcpStore.serverAuthStatuses['fixture-remote'] = {
      state: 'authenticated',
      authenticated: true,
      persistent: true
    }
    await flushPromises()
    expect(wrapper.text()).not.toContain(memoryOnly)

    mcpStore.serverAuthStatuses['fixture-remote'].persistent = false
    await flushPromises()
    expect(wrapper.text()).toContain(memoryOnly)
  })

  it('offers no sign-in for a plugin MCP server that is switched off', async () => {
    const { wrapper } = await mountDetail({
      pluginId: 'com.deepchat.plugins.fixture',
      enabled: false,
      mcpServer: { serverId: 'fixture-remote' },
      authState: 'required'
    })

    expect(wrapper.text()).toContain('fixture-remote')
    expect(wrapper.find('[data-testid="mcp-server-authenticate"]').exists()).toBe(false)
  })

  it('uses the plugin enable button to start Feishu remote too', async () => {
    const { wrapper, pluginClient, remoteControlClient } = await mountDetail()

    expect(wrapper.find('[data-testid="remote-settings"]').attributes('data-hide-toggle')).toBe(
      'true'
    )
    expect(findRemoteSettingsKey(wrapper)).toBe('feishu:0')

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Enable')!
      .trigger('click')
    await flushPromises()

    expect(pluginClient.enablePlugin).toHaveBeenCalledWith('com.deepchat.plugins.feishu')
    expect(remoteControlClient.saveChannelSettings).toHaveBeenCalledWith(
      'feishu',
      expect.objectContaining({ remoteEnabled: true })
    )
    expect(pluginClient.getPlugin).toHaveBeenCalledTimes(1)
    expect(wrapper.findAll('button').some((button) => button.text() === 'Disable')).toBe(true)
    expect(findRemoteSettingsKey(wrapper)).toBe('feishu:1')
  })

  it('uses the top detail button to start remote virtual plugins', async () => {
    const { wrapper, pluginClient, remoteControlClient } = await mountDetail({
      pluginId: 'remote:telegram'
    })

    expect(pluginClient.getPlugin).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="remote-settings"]').attributes()).toMatchObject({
      'data-channel': 'telegram',
      'data-hide-toggle': 'true',
      'data-hide-header': 'true'
    })

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Enable')!
      .trigger('click')
    await flushPromises()

    expect(remoteControlClient.saveChannelSettings).toHaveBeenCalledWith(
      'telegram',
      expect.objectContaining({ remoteEnabled: true })
    )
    expect(wrapper.findAll('button').some((button) => button.text() === 'Disable')).toBe(true)
  })
})
