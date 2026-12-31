import { act, renderHook, waitFor } from '@testing-library/react-native';
import { FailedError } from '@stripe/react-native-core';
import { useNativeController } from '../src/internal/useNativeController';

type FakeController = {
  id: number;
  destroy: jest.Mock<Promise<void>, []>;
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function controller(id: number): FakeController {
  return {
    id,
    destroy: jest.fn(async () => undefined),
  };
}

describe('useNativeController', () => {
  it('creates a controller and reports it ready', async () => {
    const created = controller(1);
    const create = jest.fn(async () => created);
    const { result, unmount } = renderHook(() =>
      useNativeController(create, [])
    );

    expect(result.current.status).toBe('loading');
    expect(result.current.controller).toBeNull();
    expect(result.current.error).toBeNull();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.current.controller).toBe(created);
    expect(result.current.error).toBeNull();
    expect(created.destroy).not.toHaveBeenCalled();

    unmount();
  });

  it('re-creates the controller when the inputs change', async () => {
    const first = controller(1);
    const second = controller(2);
    const create = jest.fn(async (id: number) => (id === 1 ? first : second));
    const { result, rerender, unmount } = renderHook(
      ({ id }: { id: number }) => useNativeController(() => create(id), [id]),
      { initialProps: { id: 1 } }
    );

    await waitFor(() => expect(result.current.controller).toBe(first));

    rerender({ id: 2 });
    expect(result.current.status).toBe('loading');
    expect(result.current.controller).toBeNull();
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.controller).toBe(second));
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(second.destroy).not.toHaveBeenCalled();
    expect(result.current.status).toBe('ready');
    expect(create).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('discards a stale load and destroys the controller it created', async () => {
    const firstLoad = deferred<FakeController>();
    const first = controller(1);
    const second = controller(2);
    const create = jest
      .fn<Promise<FakeController>, [number]>()
      .mockImplementationOnce(() => firstLoad.promise)
      .mockImplementationOnce(async () => second);
    const { result, rerender, unmount } = renderHook(
      ({ id }: { id: number }) => useNativeController(() => create(id), [id]),
      { initialProps: { id: 1 } }
    );

    expect(create).toHaveBeenCalledTimes(1);
    rerender({ id: 2 });
    await waitFor(() => expect(result.current.controller).toBe(second));

    await act(async () => {
      firstLoad.resolve(first);
      await Promise.resolve();
    });
    await waitFor(() => expect(first.destroy).toHaveBeenCalledTimes(1));
    expect(result.current.controller).toBe(second);
    expect(second.destroy).not.toHaveBeenCalled();
    expect(result.current.status).toBe('ready');

    unmount();
  });

  it('destroys the controller on unmount', async () => {
    const created = controller(1);
    const { result, unmount } = renderHook(() =>
      useNativeController(async () => created, [])
    );

    await waitFor(() => expect(result.current.controller).toBe(created));
    unmount();
    await waitFor(() => expect(created.destroy).toHaveBeenCalledTimes(1));
  });

  it('destroys a controller that finishes creating after unmount', async () => {
    const load = deferred<FakeController>();
    const created = controller(1);
    const { unmount } = renderHook(() =>
      useNativeController(() => load.promise, [])
    );

    unmount();
    await act(async () => {
      load.resolve(created);
      await Promise.resolve();
    });
    await waitFor(() => expect(created.destroy).toHaveBeenCalledTimes(1));
  });

  it('reports a create failure and reloads by creating again', async () => {
    const created = controller(1);
    const create = jest
      .fn<Promise<FakeController>, []>()
      .mockRejectedValueOnce(new Error('create failed'))
      .mockResolvedValueOnce(created);
    const { result, unmount } = renderHook(() =>
      useNativeController(create, [])
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.controller).toBeNull();
    expect(result.current.error?.message).toBe('create failed');

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.reload();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await pending;
    expect(result.current.controller).toBe(created);
    expect(result.current.error).toBeNull();
    expect(create).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('reports a rejection that is not an Error as a FailedError', async () => {
    const create = jest.fn(() => Promise.reject('not an Error'));
    const { result, unmount } = renderHook(() =>
      useNativeController(create, [])
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBeInstanceOf(FailedError);

    unmount();
  });

  it('reports loading on the render where the inputs change after an error', async () => {
    const created = controller(1);
    const create = jest
      .fn<Promise<FakeController>, [number]>()
      .mockRejectedValueOnce(new Error('create failed'))
      .mockResolvedValueOnce(created);
    const { result, rerender, unmount } = renderHook(
      ({ id }: { id: number }) => useNativeController(() => create(id), [id]),
      { initialProps: { id: 1 } }
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('create failed');

    rerender({ id: 2 });
    expect(result.current.status).toBe('loading');
    expect(result.current.controller).toBeNull();
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.controller).toBe(created));

    unmount();
  });

  it('settles reload on unmount and resolves reload after unmount', async () => {
    const first = controller(1);
    const reloadLoad = deferred<FakeController>();
    const reloaded = controller(2);
    const create = jest
      .fn<Promise<FakeController>, []>()
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(() => reloadLoad.promise);
    const { result, unmount } = renderHook(() =>
      useNativeController(create, [])
    );

    await waitFor(() => expect(result.current.controller).toBe(first));

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.reload();
    });
    const reload = result.current.reload;
    unmount();
    await expect(pending).resolves.toBeUndefined();
    await expect(reload()).resolves.toBeUndefined();

    await act(async () => {
      reloadLoad.resolve(reloaded);
      await Promise.resolve();
    });
    await waitFor(() => expect(first.destroy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(reloaded.destroy).toHaveBeenCalledTimes(1));
  });
});
