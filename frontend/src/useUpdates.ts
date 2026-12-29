import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri, request } from './api';
import { checkDue, noteChecked, updateRoute, type FoundUpdate, type RouteConfig, type UpdateState } from './updates';

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Whether this build takes updates. False in a browser, the demo and a build without the key. */
export async function updatesSupported(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('update_support');
  } catch {
    return false;
  }
}

/** Re-read network settings before each operation. The last-rendered settings may have changed. */
async function currentRoute(): Promise<{ proxy: string | null }> {
  const route = updateRoute(await request<RouteConfig>('/system/config'));
  if ('refused' in route) throw new Error(route.refused);
  return route;
}

export function useUpdates(engineReady: boolean) {
  const [supported, setSupported] = useState(false);
  const [state, setState] = useState<UpdateState>({ phase: 'idle' });
  const busy = useRef(false);
  const launchCheckStarted = useRef(false);

  useEffect(() => {
    void updatesSupported().then(setSupported);
  }, []);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setState({ phase: 'checking' });
    try {
      const route = await currentRoute();
      const { invoke } = await import('@tauri-apps/api/core');
      const update = await invoke<FoundUpdate | null>('check_update', route);
      noteChecked(localStorage, Date.now());
      setState(update ? { phase: 'found', update } : { phase: 'current' });
    } catch (err) {
      setState({ phase: 'failed', reason: reason(err) });
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!supported || !engineReady || launchCheckStarted.current) return;
    launchCheckStarted.current = true;
    if (checkDue(localStorage, Date.now())) void check();
  }, [check, engineReady, supported]);

  const install = async () => {
    if (busy.current || state.phase !== 'found') return;
    busy.current = true;
    setState({ phase: 'installing', update: state.update });
    try {
      const route = await currentRoute();
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('install_update', { ...route, version: state.update.version });
    } catch (err) {
      setState({ phase: 'failed', reason: reason(err) });
    } finally {
      busy.current = false;
    }
  };

  return { supported, state, check, install };
}
