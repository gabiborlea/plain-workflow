export type ConfigView = { text: string; error: string }

declare module 'claude-code' {
  interface PluginState {
    'plain-config': { view: Shaped<ConfigView> }
  }
}
