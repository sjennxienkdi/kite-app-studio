// This switch is resolved at build time. Hosted demos never probe a visitor's localhost.
export const browserDemo = import.meta.env?.MODE === "demo";
