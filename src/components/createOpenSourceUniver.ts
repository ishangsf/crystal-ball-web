import { LogLevel, Univer, type IUniverConfig, type Plugin, type PluginCtor } from '@univerjs/core';
import { FUniver } from '@univerjs/core/lib/facade';

type OpenSourcePreset = {
  plugins: Array<PluginCtor<Plugin> | [PluginCtor<Plugin>, unknown]>;
};

type OpenSourceUniverOptions = Partial<IUniverConfig> & {
  presets: OpenSourcePreset[];
};

/**
 * Minimal preset bootstrap kept inside the application so the OSS renderer
 * never depends on the @univerjs/presets aggregate package. That aggregate
 * also installs optional @univerjs-pro modules, which are outside this
 * project's open-source dependency boundary.
 */
export function createOpenSourceUniver(options: OpenSourceUniverOptions) {
  const { presets, ...univerConfig } = options;
  const univer = new Univer({ logLevel: LogLevel.WARN, ...univerConfig });
  const plugins = new Map<string, { plugin: PluginCtor<Plugin>; options?: unknown }>();

  for (const preset of presets) {
    for (const entry of preset.plugins) {
      const [plugin, pluginOptions] = Array.isArray(entry) ? entry : [entry, undefined];
      plugins.delete(plugin.pluginName);
      plugins.set(plugin.pluginName, { plugin, options: pluginOptions });
    }
  }

  for (const { plugin, options: pluginOptions } of plugins.values()) {
    univer.registerPlugin(plugin, pluginOptions as never);
  }

  return { univer, univerAPI: FUniver.newAPI(univer) };
}
