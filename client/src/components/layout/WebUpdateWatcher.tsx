import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Capacitor } from "@capacitor/core";
import { CHECK_EVERY_MS, CURRENT_BUILD_ID, fetchDeployedBuildId, isNewerBuild } from "@/lib/webUpdate";

/**
 * Website only: when a newer deploy is live, the next screen change does a
 * full load, so an open tab never keeps running old code (lib/webUpdate.ts).
 */
export function WebUpdateWatcher() {
  const [location] = useLocation();
  const pending = useRef(false);
  const lastCheck = useRef(0);
  const firstLocation = useRef(location);

  useEffect(() => {
    if (Capacitor.isNativePlatform() || import.meta.env.DEV || !CURRENT_BUILD_ID) return;

    const check = async () => {
      if (pending.current || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastCheck.current < CHECK_EVERY_MS) return;
      lastCheck.current = now;
      if (isNewerBuild(CURRENT_BUILD_ID, await fetchDeployedBuildId())) pending.current = true;
    };

    // The first check waits a full interval: a fresh page load is already current.
    lastCheck.current = Date.now();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  useEffect(() => {
    if (location === firstLocation.current) return;
    firstLocation.current = location;
    // The router has already moved to the new address; load it fresh.
    if (pending.current) window.location.reload();
  }, [location]);

  return null;
}
