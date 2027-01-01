// This switch is resolved at build time. Hosted demos never probe a visitor's localhost.
export const browserDemo = import.meta.env?.MODE === "demo";
// A regular demo build remains completely on-device. The owner must opt in at build time.
export const demoRelay = browserDemo ? import.meta.env?.VITE_KITE_RELAY || "" : "";
