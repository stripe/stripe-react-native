import { type HostComponent, type ViewProps } from 'react-native';
export interface NativeProps extends ViewProps {
  keyboardShouldPersistTaps: boolean;
}
type ComponentType = HostComponent<NativeProps>;
declare const _default: ComponentType;
export default _default;
