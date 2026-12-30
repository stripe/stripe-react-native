import { type TurboModule } from 'react-native';
export interface Spec extends TurboModule {
  handleURLCallback(url: string): Promise<boolean>;
  /** @PrivatePreview */
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}
declare const _default: Spec;
export default _default;
