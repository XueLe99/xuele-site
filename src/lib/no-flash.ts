import { STORAGE, THEME_COLOR } from "@/config";

/**
 * Blocking inline script for <head>. Runs before first paint:
 * - applies the stored theme, or the system preference when nothing is stored
 *   (no-JS and private-mode fallback: the server's `dark` class)
 * - syncs <meta name="theme-color">
 * - sets <html data-fx="off"> when effects were disabled
 * Does not write localStorage. Keep in sync with src/lib/prefs.ts.
 */
export const noFlashScript = `(function(){try{var d=document.documentElement,v=null;try{v=localStorage.getItem(${JSON.stringify(
  STORAGE.theme,
)})}catch(e){}var t=v==="light"||v==="dark"?v:(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");d.classList.toggle("light",t==="light");d.classList.toggle("dark",t==="dark");d.style.setProperty("--tp",t==="light"?"1":"0");d.dataset.ink=t==="light"?"on-light":"on-dark";d.dataset.settled=t==="light"?"light":"dark";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="light"?${JSON.stringify(
  THEME_COLOR.light,
)}:${JSON.stringify(
  THEME_COLOR.dark,
)});try{if(localStorage.getItem(${JSON.stringify(
  STORAGE.fxOff,
)})==="1")d.setAttribute("data-fx","off")}catch(e){}}catch(e){}})()`;
