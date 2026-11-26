// No "use client": a string exported from a client module reaches server components as a reference.
export const THEME_STORAGE_KEY = "theme";

export type Theme = "light" | "dark";

export const themeScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
