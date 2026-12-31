// @ts-expect-error - React Native internal, untyped under the Strict API
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';

export const focusInput = (input: unknown) => {
  TextInputState.focusInput(input);
};

export const blurInput = (input: unknown) => {
  TextInputState.blurInput(input);
};

export const registerInput = (input: unknown) => {
  TextInputState.registerInput(input);
};

export const unregisterInput = (input: unknown) => {
  TextInputState.unregisterInput(input);
};

export const currentlyFocusedInput = () => {
  return TextInputState.currentlyFocusedInput();
};
