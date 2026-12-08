import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type { Styles } from '../types/auBecsDebitForm';
import type { UnsafeMixed } from './unsafeMixed';

type FormDetailsEvent = Readonly<{
  accountNumber: string;
  bsbNumber: string;
  email: string;
  name: string;
}>;

export interface NativeProps extends ViewProps {
  companyName: string;
  onCompleteAction: CodegenTypes.DirectEventHandler<FormDetailsEvent>;
  formStyle?: UnsafeMixed<Styles>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'AuBECSDebitForm'
) as ComponentType;
