"use client";

import { useEffect, useSyncExternalStore } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
interface PwaState {
  install: "checking" | "unavailable" | "available" | "accepted" | "dismissed" | "installed";
  ios: boolean;
  standalone: boolean;
  installing: boolean;
  worker: "checking" | "active" | "installing" | "unavailable" | "error";
  update: "idle" | "waiting" | "activating" | "ready";
  checkingUpdate: boolean;
  installMessage: string;
  updateMessage: string;
}
const initial: PwaState = { install: "checking", ios: false, standalone: false, installing: false, worker: "checking", update: "idle", checkingUpdate: false, installMessage: "", updateMessage: "" };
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
    if (state.install !== "installed") publish({ install: choice.outcome === "accepted" ? "accepted" : "dismissed", installMessage: choice.outcome === "accepted" ? "Installasjonen er startet. Følg nettleserens dialog." : "Installasjonen ble avbrutt. Du kan fortsette i nettleseren." });
  } catch { publish({ install: "unavailable", installMessage: "Nettleseren kunne ikke åpne installasjonen. Bruk nettlesermenyen eller prøv igjen senere." }); }
  finally { publish({ installing: false }); }
}

export async function checkPwaUpdate() {
  if (!registration || state.checkingUpdate) return;
  publish({ checkingUpdate: true, updateMessage: "Ser etter oppdateringer …" });
  try {
    await registration.update();
    if (registration.waiting) publish({ update: "waiting", updateMessage: "En oppdatering er klar. Du kan aktivere den uten å laste siden på nytt." });
    else if (registration.installing) publish({ updateMessage: "En oppdatering lastes ned." });
    else if (state.update !== "ready") publish({ updateMessage: "Ingen ny versjon ble funnet nå." });
  } catch { publish({ updateMessage: "Kunne ikke se etter oppdateringer. Kontroller nettforbindelsen og prøv igjen." }); }
  finally { publish({ checkingUpdate: false }); }
}

export function activatePwaUpdate() {
  const waiting = registration?.waiting;
  if (!waiting) { publish({ update: "idle", updateMessage: "Oppdateringen venter ikke lenger. Se etter oppdateringer igjen." }); return; }
  publish({ update: "activating", updateMessage: "Aktiverer oppdateringen. Siden lastes ikke på nytt automatisk." });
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
      publish({ standalone, ...(standalone ? { install: "installed" as const } : {}) });
    };
    const invitation = (event: Event) => { event.preventDefault(); prompt = event as InstallPrompt; publish({ install: "available", installMessage: "" }); };
    const installed = () => { prompt = null; publish({ install: "installed", installing: false, installMessage: "LifeHint er installert." }); updateDisplay(); };
    publish({ install: "unavailable", ios: /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) });
    updateDisplay();
    window.addEventListener("beforeinstallprompt", invitation);
    window.addEventListener("appinstalled", installed);
    display.addEventListener("change", updateDisplay);
    cleanups.push(() => { window.removeEventListener("beforeinstallprompt", invitation); window.removeEventListener("appinstalled", installed); display.removeEventListener("change", updateDisplay); });
    if (!("serviceWorker" in navigator) || !window.isSecureContext) publish({ worker: "unavailable", updateMessage: "Appoppdateringer er ikke tilgjengelige i denne nettleserkonteksten. Bruk LifeHint i nettleseren." });
    else {
      const changed = () => {
        const updated = hadController || state.update === "activating";
        hadController = !!navigator.serviceWorker.controller;
        publish({ worker: "active", ...(updated ? { update: "ready" as const, updateMessage: "Oppdateringen er aktivert. Last siden på nytt når alle opplysninger er lagret." } : {}) });
      };
      navigator.serviceWorker.addEventListener("controllerchange", changed);
      cleanups.push(() => navigator.serviceWorker.removeEventListener("controllerchange", changed));
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((registered) => {
        if (disposed) return;
        registration = registered;
        const inspect = () => {
          if (registered.waiting) publish({ worker: "active", update: "waiting", updateMessage: "En oppdatering er klar. Du kan aktivere den uten å laste siden på nytt." });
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
      }).catch(() => { if (!disposed) publish({ worker: "error", updateMessage: "Appstøtten kunne ikke registreres. Journalskjemaene kan fortsatt brukes med nettforbindelse." }); });
    }
    return () => { disposed = true; cleanups.forEach((cleanup) => cleanup()); };
  }, []);
  return null;
}
