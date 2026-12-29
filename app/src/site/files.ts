/** Paths to the site's local files under app/public (never a third-party host). */
const base = import.meta.env.BASE_URL;
export const art = (f: string) => `${base}art/${f}`;
export const brandFile = (f: string) => `${base}brand/${f}`;
export const marketFile = (f: string) => `${base}markets/${f}`;
