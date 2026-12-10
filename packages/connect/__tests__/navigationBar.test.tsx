import React from 'react';
import { render } from '@testing-library/react-native';
import { type ViewInstance } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { NavigationBar } from '../src/NavigationBar';

function nativeNavigationBar(root: ReactTestInstance): ReactTestInstance {
  const bar = root.findAll((node) => String(node.type) === 'NavigationBar')[0];
  if (bar == null) {
    throw new Error('expected the native NavigationBar');
  }
  return bar;
}

describe('NavigationBar', () => {
  it('passes the title through and calls onCloseButtonPress', () => {
    const onCloseButtonPress = jest.fn();
    const view = render(
      <NavigationBar
        title="Payments"
        onCloseButtonPress={onCloseButtonPress}
        testID="navigation-bar"
        style={{ height: 56 }}
      />
    );
    const bar = nativeNavigationBar(view.UNSAFE_root);
    expect(bar.props.title).toBe('Payments');
    expect(bar.props.testID).toBe('navigation-bar');
    expect(bar.props.style).toEqual({ height: 56 });
    bar.props.onCloseButtonPress();
    expect(onCloseButtonPress).toHaveBeenCalledTimes(1);
  });

  it('omits the title and the close handler when those props are absent', () => {
    const view = render(
      <NavigationBar testID="navigation-bar" style={{ height: 56 }} />
    );
    const bar = nativeNavigationBar(view.UNSAFE_root);
    expect(bar.props.title).toBeUndefined();
    expect(bar.props.onCloseButtonPress).toBeUndefined();
    expect(bar.props.style).toEqual({ height: 56 });
  });

  it('forwards a ref to the native bar', () => {
    const ref = React.createRef<ViewInstance>();
    render(<NavigationBar ref={ref} testID="navigation-bar" />);
    expect(ref.current).toBeTruthy();
  });
});
