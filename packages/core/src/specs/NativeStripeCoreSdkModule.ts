import { TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

export interface Spec extends TurboModule {
  initialise(params: Object): Promise<void>;
  createRadarSession(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeSdk');
