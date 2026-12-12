import { useLayoutEffect, useRef, type MutableRefObject } from 'react';

/** A ref that holds the latest committed value, for stable callbacks. */
export function useLatest<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
