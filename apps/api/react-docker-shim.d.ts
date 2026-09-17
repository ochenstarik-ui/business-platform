declare namespace React {
  export type ReactNode = unknown;
  export type FC<P = Record<string, unknown>> = (props: P) => unknown;
  export interface Context<T> {
    Provider: FC<{ value: T; children?: ReactNode }>;
    Consumer: FC<{ children: (value: T) => ReactNode }>;
  }
}

declare module 'react' {
  export function createContext<T>(defaultValue: T): React.Context<T>;
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useMemo<T>(factory: () => T, deps?: readonly unknown[]): T;
  export function useState<T>(initialState: T | (() => T)): [T, (newState: T | ((prev: T) => T)) => void];
  export function useContext<T>(context: React.Context<T>): T;
  export type ReactNode = unknown;
  export type FC<P = Record<string, unknown>> = (props: P) => unknown;
  export type Context<T> = React.Context<T>;
  const React: {
    createContext: typeof createContext;
    useEffect: typeof useEffect;
    useMemo: typeof useMemo;
    useState: typeof useState;
    useContext: typeof useContext;
  };
  export default React;
}

declare module 'react/jsx-runtime' {
  export const jsx: unknown;
  export const jsxs: unknown;
  export const Fragment: unknown;
}
