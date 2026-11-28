// Tile definition for "Inventory": weekly counts, deliveries, usage rates and what to buy.
export default {
  id: "inventory",
  name: "Inventory",
  icon: "📦",
  blurb: "Weekly counts, usage and what to buy",
  accent: "orange",
  status: "live",
  levels: { use: "Do the weekly count and log deliveries", manage: "Also add and change items, fix entries and settings" },
  load: () => import("./index.js"),
};
