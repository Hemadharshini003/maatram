import { mockApi } from "./mockApi.js";
import { httpApi } from "./http.js";

export const USE_MOCK = (import.meta.env?.VITE_USE_MOCK ?? "true") !== "false";
export const api = USE_MOCK ? mockApi : httpApi;
export { TRANSITIONS } from "./mockApi.js";
