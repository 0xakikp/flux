// Connects the macOS menu bar (desktop/src-tauri/src/menu.rs) to the app: chosen items arrive as
// FLUX Command ids, and the app reports which items apply and which are checked (menuModel.ts).
import { useEffect, useEffectEvent } from 'react';
import { isMacDesktop } from './api';
import { menuState, type MenuFacts } from './menuModel';

/**
 * Keeps the menu bar in step with `facts` and passes chosen items to `run`. Only the macOS app
 * has a menu bar; elsewhere this does nothing, and `facts` is never called.
 */
export function useNativeMenu(facts: () => MenuFacts, run: (id: string) => void) {
  const chosen = useEffectEvent(run);
  const state = isMacDesktop ? JSON.stringify(menuState(facts())) : '';
  useEffect(() => {
    if (!isMacDesktop) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void import('@tauri-apps/api/event')
      .then(({ listen }) => listen<string>('flux-menu', (event) => chosen(event.payload)))
      .then((unlisten) => {
        if (gone) unlisten();
        else stop = unlisten;
      });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  useEffect(() => {
    if (!state) return;
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('menu_state', JSON.parse(state)))
      .catch(() => {});
  }, [state]);
}
