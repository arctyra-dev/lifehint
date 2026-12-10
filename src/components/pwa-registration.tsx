"use client";

import { useEffect, useSyncExternalStore } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
interface PwaState {
  install: "checking" | "unavailable" | "available" | "accepted" | "dismissed" | "installed";
  ios: boolean;
  installing: boolean;
  worker: "checking" | "active" | "installing" | "unavailable" | "error";
  update: "idle" | "waiting" | "activating" | "ready";
  checkingUpdate: boolean;
  installMessage: string;
  updateMessage: string;
}
const initial: PwaState = { install: "checking", ios: false, installing: false, worker: "checking", update: "idle", checkingUpdate: false, installMessage: "", updateMessage: "" };
let state = initial;
let prompt: InstallPrompt | null = null;
let registration: ServiceWorkerRegistration | null = null;
const listeners = new Set<() => void>();
function publish(change: Partial<PwaState>) { state = { ...state, ...change }; listeners.forEach((listener) => listener()); }
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function snapshot() { return state; }
function serverSnapshot() { return initial; }

export function usePwaLifecycle() { return useSyncExternalStore(subscribe, snapshot, serverSnapshot); }

export async function installPwa() {
  const invitation = prompt;
  if (!invitation || state.installing) return;
  prompt = null;
  publish({ installing: true, installMessage: "" });
  try {
    await invitation.prompt();
    const choice = await invitation.userChoice;
    if (state.install !== "installed") publish({ install: choice.outcome === "accepted" ? "accepted" : "dismissed", installMessage: choice.outcome === "accepted" ? "Installasjonen er i gang." : "Installasjonen ble avbrutt." });
  } catch { publish({ install: "unavailable", installMessage: "Kunne ikke starte installeringen. Prøv igjen senere." }); }
  finally { publish({ installing: false }); }
}

export async function checkPwaUpdate() {
  if (!registration || state.checkingUpdate) return;
  publish({ checkingUpdate: true, updateMessage: "Ser etter oppdateringer …" });
  try {
    await registration.update();
    if (registration.waiting) publish({ update: "waiting", updateMessage: "En oppdatering er klar." });
    else if (registration.installing) publish({ updateMessage: "En oppdatering lastes ned." });
    else if (state.update !== "ready") publish({ updateMessage: "Du har nyeste versjon." });
  } catch { publish({ updateMessage: "Kunne ikke se etter oppdateringer. Sjekk nettet og prøv igjen." }); }
  finally { publish({ checkingUpdate: false }); }
}

export function activatePwaUpdate() {
  const waiting = registration?.waiting;
  if (!waiting) { publish({ update: "idle", updateMessage: "Oppdateringen venter ikke lenger. Se etter oppdateringer igjen." }); return; }
  publish({ update: "activating", updateMessage: "Aktiverer oppdateringen …" });
  try { waiting.postMessage({ type: "ACTIVATE_UPDATE" }); }
  catch { publish({ update: "waiting", updateMessage: "Oppdateringen kunne ikke aktiveres. Prøv igjen eller se etter oppdateringer på nytt." }); }
}

export function reloadPwa() { if (state.update === "ready") window.location.reload(); }

export function PwaRegistration() {
  useEffect(() => {
    let disposed = false;
    let hadController = "serviceWorker" in navigator && !!navigator.serviceWorker.controller;
    const cleanups: (() => void)[] = [];
    const display = window.matchMedia("(display-mode: standalone)");
    const updateDisplay = () => {
      const standalone = display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (standalone) publish({ install: "installed", installMessage: "" });
    };
    const invitation = (event: Event) => { event.preventDefault(); prompt = event as InstallPrompt; publish({ install: "available", installMessage: "" }); };
    const installed = () => { prompt = null; publish({ install: "installed", installing: false, installMessage: "" }); updateDisplay(); };
    publish({ install: "unavailable", ios: /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) });
    updateDisplay();
    window.addEventListener("beforeinstallprompt", invitation);
    window.addEventListener("appinstalled", installed);
    display.addEventListener("change", updateDisplay);
    cleanups.push(() => { window.removeEventListener("beforeinstallprompt", invitation); window.removeEventListener("appinstalled", installed); display.removeEventListener("change", updateDisplay); });
    if (!("serviceWorker" in navigator) || !window.isSecureContext) publish({ worker: "unavailable", updateMessage: "Du kan bruke LifeHint her. Appoppdateringer er utilgjengelige i denne nettleseren." });
    else {
      const changed = () => {
        const updated = hadController || state.update === "activating";
        hadController = !!navigator.serviceWorker.controller;
        publish({ worker: "active", ...(updated ? { update: "ready" as const, updateMessage: "Lagre det du jobber med. Last siden på nytt for å bruke oppdateringen." } : {}) });
      };
      navigator.serviceWorker.addEventListener("controllerchange", changed);
      cleanups.push(() => navigator.serviceWorker.removeEventListener("controllerchange", changed));
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((registered) => {
        if (disposed) return;
        registration = registered;
        const inspect = () => {
          if (registered.waiting) publish({ worker: "active", update: "waiting", updateMessage: "En oppdatering er klar." });
          else if (registered.installing) publish({ worker: "installing" });
          else publish({ worker: "active" });
        };
        const trackInstalling = () => {
          inspect();
          const worker = registered.installing;
          if (!worker) return;
          const changedState = () => { if (!disposed) inspect(); };
          worker.addEventListener("statechange", changedState);
          cleanups.push(() => worker.removeEventListener("statechange", changedState));
        };
        registered.addEventListener("updatefound", trackInstalling);
        cleanups.push(() => registered.removeEventListener("updatefound", trackInstalling));
        trackInstalling();
      }).catch(() => { if (!disposed) publish({ worker: "error", updateMessage: "Kunne ikke klargjøre appoppdateringer. Du kan fortsatt bruke LifeHint her." }); });
    }
    return () => { disposed = true; cleanups.forEach((cleanup) => cleanup()); };
  }, []);
  return null;
}
