import type { ExportedConfig } from '@expo/config-plugins';
import fs from 'fs';
import path from 'path';

import onrampPlugin, {
  DEFAULT_CAMERA_PERMISSION,
  setCameraUsageDescription,
  withOnrampPlugin,
} from '../plugin/withOnramp';

const baseConfig = { name: 'OnrampTest', slug: 'onramp-test' };

async function evaluateInfoPlist(
  config: ExportedConfig,
  infoPlist: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const infoPlistMod = config.mods?.ios?.infoPlist;
  if (!infoPlistMod) {
    throw new Error('The Onramp plugin did not register an Info.plist mod');
  }
  const evaluated = await infoPlistMod({
    ...config,
    modRequest: { platform: 'ios' },
    modResults: infoPlist,
  } as Parameters<typeof infoPlistMod>[0]);
  return evaluated.modResults as Record<string, unknown>;
}

describe('onramp Expo plugin', () => {
  it('sets the default camera usage description when the app has none', () => {
    expect(setCameraUsageDescription({})).toEqual({
      NSCameraUsageDescription: DEFAULT_CAMERA_PERMISSION,
    });
    expect(DEFAULT_CAMERA_PERMISSION).toBe(
      'This app uses the camera to take a picture of your identity documents'
    );
  });

  it("keeps the app's own camera usage description", () => {
    expect(
      setCameraUsageDescription({ NSCameraUsageDescription: 'Scan cards' })
    ).toEqual({ NSCameraUsageDescription: 'Scan cards' });
  });

  it('uses cameraPermission over an existing value', () => {
    expect(
      setCameraUsageDescription(
        { NSCameraUsageDescription: 'Scan cards', Other: true },
        { cameraPermission: 'Verify your identity' }
      )
    ).toEqual({
      NSCameraUsageDescription: 'Verify your identity',
      Other: true,
    });
  });

  it('applies through the Info.plist mod and keeps an app.json value', async () => {
    const config = withOnrampPlugin(baseConfig, {}) as ExportedConfig;
    await expect(evaluateInfoPlist(config, {})).resolves.toEqual({
      NSCameraUsageDescription: DEFAULT_CAMERA_PERMISSION,
    });
    // Expo merges ios.infoPlist from app config into modResults before plugins run.
    await expect(
      evaluateInfoPlist(config, { NSCameraUsageDescription: 'From app.json' })
    ).resolves.toEqual({ NSCameraUsageDescription: 'From app.json' });

    const custom = withOnrampPlugin(baseConfig, {
      cameraPermission: 'Custom',
    }) as ExportedConfig;
    await expect(
      evaluateInfoPlist(custom, { NSCameraUsageDescription: 'From app.json' })
    ).resolves.toEqual({ NSCameraUsageDescription: 'Custom' });
  });

  it('changes nothing on Android and nothing about linking', () => {
    const config = onrampPlugin(baseConfig) as ExportedConfig;
    expect(config.mods?.android).toBeUndefined();
    expect(Object.keys(config.mods?.ios ?? {})).toEqual(['infoPlist']);
    const packageDir = path.join(__dirname, '..');
    expect(fs.existsSync(path.join(packageDir, 'react-native.config.js'))).toBe(
      false
    );
    expect(
      fs.existsSync(path.join(packageDir, 'expo-module.config.json'))
    ).toBe(false);
  });

  it('runs once when an app lists it twice', () => {
    const first = onrampPlugin(baseConfig) as ExportedConfig;
    const second = onrampPlugin(first) as ExportedConfig;
    expect(second.mods?.ios?.infoPlist).toBe(first.mods?.ios?.infoPlist);
    expect(Object.keys(second._internal?.pluginHistory ?? {})).toHaveLength(1);
  });

  it('ships the plugin files in the package', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')
    ) as { files: string[] };
    expect(pkg.files).toEqual(
      expect.arrayContaining(['plugin', 'app.plugin.js'])
    );
    expect(require('../app.plugin.js')).toBe(onrampPlugin);
  });
});
