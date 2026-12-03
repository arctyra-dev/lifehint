"use client";

import { useId, useLayoutEffect, useSyncExternalStore } from "react";

const drafts = new Map<string, { dirty: boolean }>();
const subscribers = new Set<() => void>();
const hasDrafts = () => Array.from(drafts.values()).some(value => value.dirty);
const notify = () => subscribers.forEach(listener => listener());
export function useHasUnsavedDrafts() { return useSyncExternalStore(listener => { subscribers.add(listener); return () => { subscribers.delete(listener); }; }, hasDrafts, () => false); }
const warning = "Du har endringer som ikke er lagret. Vil du forkaste dem og gå videre?";
export function confirmDiscardDrafts() { return !hasDrafts() || window.confirm(warning); }
export function useDraftGuard(dirty: boolean) {
  const id = useId();
  useLayoutEffect(() => {
    const registration = { dirty }; drafts.set(id, registration); notify();
    // Next can hide an Activity before later popstate listeners run. Retain its
    // guard through that event; canceling the traversal restores the same draft.
    return () => { queueMicrotask(() => { if (drafts.get(id) === registration) { drafts.delete(id); notify(); } }); };
  }, [id, dirty]);
}

/** Draft content lives only in component memory. Guard normal links and browser navigation. */
export function NavigationGuard() {
  useLayoutEffect(() => {
    let active = true;
    let index = Number(window.history.state?.lifehintNavigationIndex ?? 0);
    let restoring = false;
    let allowed = false;
    let pendingDelta = 0;
    const push = window.history.pushState.bind(window.history);
    const replace = window.history.replaceState.bind(window.history);
    replace({ ...window.history.state, lifehintNavigationIndex: index }, "");
    const patchedPush: History["pushState"] = (state, unused, url) => { if (!active) return push(state, unused, url); index += 1; push({ ...state, lifehintNavigationIndex: index }, unused, url); };
    const patchedReplace: History["replaceState"] = (state, unused, url) => replace(active ? { ...state, lifehintNavigationIndex: index } : state, unused, url);
    window.history.pushState = patchedPush;
    window.history.replaceState = patchedReplace;
    const unload = (event: BeforeUnloadEvent) => { if (hasDrafts()) { event.preventDefault(); event.returnValue = ""; } };
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const target = new URL(anchor.href, location.href);
      if (target.pathname === location.pathname && target.search === location.search) return;
      if (!confirmDiscardDrafts()) { event.preventDefault(); event.stopPropagation(); }
    };
    const pop = (event: PopStateEvent) => {
      const target = Number(event.state?.lifehintNavigationIndex ?? index - 1);
      if (allowed) { allowed = false; index = target; return; }
      if (restoring) {
        restoring = false; event.stopImmediatePropagation();
        if (window.confirm(warning)) { allowed = true; window.history.go(pendingDelta); }
        return;
      }
      if (!hasDrafts()) { index = target; return; }
      const delta = target - index;
      if (!delta) return;
      event.stopImmediatePropagation();
      pendingDelta = delta; restoring = true; window.history.go(-delta);
    };
    const navigate = (event: NavigateEvent) => {
      if (event.navigationType !== "traverse" || !event.cancelable || !hasDrafts()) return;
      if (!confirmDiscardDrafts()) event.preventDefault();
      else allowed = true;
    };
    const navigation = "navigation" in window ? window.navigation : null;
    navigation?.addEventListener("navigate", navigate);
    document.addEventListener("click", click, true);
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", pop, true);
    return () => { active = false; navigation?.removeEventListener("navigate", navigate); if (window.history.pushState === patchedPush) window.history.pushState = push; if (window.history.replaceState === patchedReplace) window.history.replaceState = replace; document.removeEventListener("click", click, true); window.removeEventListener("beforeunload", unload); window.removeEventListener("popstate", pop, true); };
  }, []);
  return null;
}
