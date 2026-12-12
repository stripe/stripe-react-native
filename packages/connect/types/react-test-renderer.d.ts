// react-test-renderer 19 ships without types. @testing-library/react-native
// typechecks against @types/react-test-renderer; this ambient module gives the
// connect package build the same declarations for its embedded-component test.
declare module 'react-test-renderer' {
  export interface ReactTestInstance {
    instance: unknown;
    type: import('react').ElementType;
    props: { [propName: string]: any };
    parent: null | ReactTestInstance;
    children: Array<ReactTestInstance | string>;
    find(predicate: (node: ReactTestInstance) => boolean): ReactTestInstance;
    findByType(type: import('react').ElementType): ReactTestInstance;
    findByProps(props: { [propName: string]: any }): ReactTestInstance;
    findAll(
      predicate: (node: ReactTestInstance) => boolean,
      options?: { deep: boolean }
    ): ReactTestInstance[];
    findAllByType(
      type: import('react').ElementType,
      options?: { deep: boolean }
    ): ReactTestInstance[];
    findAllByProps(
      props: { [propName: string]: any },
      options?: { deep: boolean }
    ): ReactTestInstance[];
  }

  export type ReactTestRendererNode = ReactTestRendererJSON | string;

  export interface ReactTestRendererJSON {
    type: string;
    props: { [propName: string]: any };
    children: null | ReactTestRendererNode[];
  }

  export interface ReactTestRendererTree extends ReactTestRendererJSON {
    nodeType: 'component' | 'host';
    instance: unknown;
    rendered: null | ReactTestRendererTree | ReactTestRendererTree[];
  }

  export interface ReactTestRenderer {
    toJSON(): null | ReactTestRendererJSON | ReactTestRendererJSON[];
    toTree(): null | ReactTestRendererTree;
    unmount(nextElement?: import('react').ReactElement): void;
    update(nextElement: import('react').ReactElement): void;
    getInstance(): null | ReactTestInstance;
    root: ReactTestInstance;
  }

  export interface TestRendererOptions {
    createNodeMock(element: import('react').ReactElement): any;
  }

  export function create(
    nextElement: import('react').ReactElement,
    options?: TestRendererOptions
  ): ReactTestRenderer;

  export function act(callback: () => Promise<void>): Promise<undefined>;
  export function act(callback: () => void): void;
}
