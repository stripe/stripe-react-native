import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';

export interface NativeProps extends ViewProps {
  disabled: boolean;
  type: CodegenTypes.Int32;
  buttonStyle: CodegenTypes.Int32;
  buttonBorderRadius?: CodegenTypes.WithDefault<CodegenTypes.Int32, 4>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'ApplePayButton'
) as ComponentType;
