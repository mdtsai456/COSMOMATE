/** Being told of news on this device while the page is closed. */

import { api } from "./api.js";

const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;

const subscription = async () =>
  (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();

/** "on", "off", or why it cannot be: "install" first, "denied" by the user, or "unsupported". */
export async function pushState() {
  if (isApple && !isInstalled()) return "install";
  if (!("PushManager" in window) || !(await navigator.serviceWorker?.getRegistration())) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await subscription()) ? "on" : "off";
}

const tell = (method, { endpoint }) => api("/push/subscription", { method, body: { endpoint } });

/** The server's key a subscription was made with, written as the server writes it. */
const keyOf = ({ options }) =>
  btoa(String.fromCharCode(...new Uint8Array(options.applicationServerKey)))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function subscribe(key) {
  const { pushManager } = await navigator.serviceWorker.ready;
  const made = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await tell("PUT", made);
  } catch (error) {
    // The server does not know of it, so it would only look as if it were on.
    await made.unsubscribe().catch(() => {});
    throw error;
  }
}

/** Asks the user, so it has to be called while a press is being answered. */
export async function turnOn() {
  if ((await Notification.requestPermission()) !== "granted") return;
  const { key } = await api("/push/key");
  await subscribe(key);
}

export async function turnOff() {
  const made = await subscription();
  if (!made) return;
  await tell("DELETE", made);
  await made.unsubscribe();
}

/** Who is signed in now is told on this device, whoever was before. */
export async function keepOn() {
  if (globalThis.Notification?.permission !== "granted") return;
  const made = await subscription();
  if (!made) return;
  const { key } = await api("/push/key");
  if (keyOf(made) === key) return tell("PUT", made);
  // The server has another key since its data was restored. What it sends would be refused.
  await made.unsubscribe();
  await subscribe(key);
}
