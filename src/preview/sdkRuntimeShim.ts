import type { SidelinePlugin } from '@sidelineos/plugin-sdk';

export const SIDELINE_SDK_VERSION = '3.0' as const;

export function definierePlugin(plugin: SidelinePlugin): SidelinePlugin {
  return plugin;
}
