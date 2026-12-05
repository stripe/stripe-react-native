import * as ReactNative from 'react-native';

export type CardViewCommand = 'focus' | 'blur' | 'clear';

export function dispatchCardViewCommand(
  ref: object | null,
  command: CardViewCommand
): void {
  const tag = ReactNative.findNodeHandle(ref as never);
  if (typeof tag !== 'number') {
    return;
  }
  (
    ReactNative.UIManager.dispatchViewManagerCommand as unknown as (
      reactTag: number,
      commandID: string,
      commandArgs?: unknown[]
    ) => void
  )(tag, command, []);
}
