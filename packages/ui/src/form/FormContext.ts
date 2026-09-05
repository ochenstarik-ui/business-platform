import { createContext, useContext } from 'react';
import type { FormInstance } from './types.js';

export const FormContext = createContext<FormInstance<Record<string, unknown>> | null>(null);

export function useFormContext<
  T extends Record<string, unknown> = Record<string, unknown>,
>(): FormInstance<T> | null {
  return useContext(FormContext) as FormInstance<T> | null;
}
