import { createContext, useContext } from 'react';
import type { Ctx } from './lib/api';

export interface AppCtx { ctx: Ctx; reload: () => void; signOut: () => Promise<void> }
export const AppContext = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const v = useContext(AppContext);
  if (!v) throw new Error('AppContext missing');
  return v;
}
