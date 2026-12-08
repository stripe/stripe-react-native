import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { type ViewInstance } from 'react-native';
import { NavigationBar } from '../src/NavigationBar';

describe('NavigationBar', () => {
  it('shows the title and calls onCloseButtonPress', () => {
    const onCloseButtonPress = jest.fn();
    const { getByText, getByRole } = render(
      <NavigationBar
        title="Payments"
        onCloseButtonPress={onCloseButtonPress}
        testID="navigation-bar"
        style={{ height: 56 }}
      />
    );
    expect(getByText('Payments')).toBeTruthy();
    fireEvent.press(getByRole('button', { name: 'Close' }));
    expect(onCloseButtonPress).toHaveBeenCalledTimes(1);
  });

  it('omits the title and the close button when those props are absent', () => {
    const { queryByText, queryByRole, getByTestId } = render(
      <NavigationBar testID="navigation-bar" style={{ height: 56 }} />
    );
    expect(queryByText('Close')).toBeNull();
    expect(queryByRole('button')).toBeNull();
    expect(getByTestId('navigation-bar').props.style).toEqual({ height: 56 });
  });

  it('forwards a ref to the container', () => {
    const ref = React.createRef<ViewInstance>();
    render(<NavigationBar ref={ref} testID="navigation-bar" />);
    expect(ref.current).toBeTruthy();
  });
});
