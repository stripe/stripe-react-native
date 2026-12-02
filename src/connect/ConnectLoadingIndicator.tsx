import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

const SIZE = 24;
const RING_SIZE = 22;
const STROKE_WIDTH = 1.7;
const MILLIS_PER_ROTATION = 700;
// The arc runs clockwise from START_DEGREES to END_DEGREES, measured clockwise from 3 o'clock.
const START_DEGREES = -140.7;
const END_DEGREES = 90;

/**
 * The spinner Connect.js shows while it loads, so the SDK's spinner hands off to it without a visible change.
 * Like Connect.js, it starts at an angle taken from the current time, so a spinner that replaces another one
 * continues the same motion.
 */
export function ConnectLoadingIndicator({
  color,
  hidden = false,
  style,
}: {
  color: string;
  /** Removes the spinner in the same frame Connect.js shows its own loading state */
  hidden?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  // In turns, so a value of 1.25 is a quarter turn past the starting point.
  const rotation = useRef(new Animated.Value(0)).current;

  const rotate = useMemo(
    () =>
      rotation.interpolate({
        inputRange: [0, 2],
        outputRange: ['0deg', '720deg'],
      }),
    [rotation]
  );

  useLayoutEffect(() => {
    // Read the clock as the animation starts, not at render, so it doesn't trail Connect.js's spinner.
    const startTurn = (Date.now() % MILLIS_PER_ROTATION) / MILLIS_PER_ROTATION;
    rotation.setValue(startTurn);
    const animation = Animated.loop(
      Animated.timing(rotation, {
        toValue: startTurn + 1,
        duration: MILLIS_PER_ROTATION,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    animation.start();
    return () => animation.stop();
  }, [rotation]);

  if (hidden) return null;

  const halfRing = { borderTopColor: color, borderRightColor: color };
  return (
    <View
      accessibilityRole="progressbar"
      pointerEvents="none"
      style={[styles.container, style]}
    >
      <Animated.View style={[styles.spinner, { transform: [{ rotate }] }]}>
        <View
          style={[styles.halfRing, halfRing, rotated(START_DEGREES + 135)]}
        />
        <View style={[styles.halfRing, halfRing, rotated(END_DEGREES - 45)]} />
        <View
          style={[
            styles.cap,
            capPosition(START_DEGREES),
            { backgroundColor: color },
          ]}
        />
        <View
          style={[
            styles.cap,
            capPosition(END_DEGREES),
            { backgroundColor: color },
          ]}
        />
      </Animated.View>
    </View>
  );
}

const rotated = (degrees: number) => ({
  transform: [{ rotate: `${degrees}deg` }],
});

const capPosition = (degrees: number) => {
  const radius = (RING_SIZE - STROKE_WIDTH) / 2;
  const radians = (degrees * Math.PI) / 180;
  return {
    left: SIZE / 2 + radius * Math.cos(radians) - STROKE_WIDTH / 2,
    top: SIZE / 2 + radius * Math.sin(radians) - STROKE_WIDTH / 2,
  };
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  spinner: {
    width: SIZE,
    height: SIZE,
  },
  // A ring with only its top and right borders drawn covers half a turn, from -135° to 45°.
  halfRing: {
    position: 'absolute',
    left: (SIZE - RING_SIZE) / 2,
    top: (SIZE - RING_SIZE) / 2,
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: STROKE_WIDTH,
    borderColor: 'transparent',
  },
  cap: {
    position: 'absolute',
    width: STROKE_WIDTH,
    height: STROKE_WIDTH,
    borderRadius: STROKE_WIDTH / 2,
  },
});
