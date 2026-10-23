"use client";
import { useEffect } from "react";
export function PwaRegistration() { useEffect(() => { if ("serviceWorker" in navigator && window.isSecureContext) { void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => { /* Journaling remains usable if PWA registration is unavailable. */ }); } }, []); return null; }
