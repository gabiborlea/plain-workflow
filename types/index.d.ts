export type ConfigView = { text: string; error: string }

declare module 'claude-code' {
  interface PluginState {
    'plain-workflow': { view: Shaped<ConfigView> }
  }
}
