// Tile definition for "Sales": log each day's sales, see week/month trends, slow days and events.
export default {
  id: "sales",
  name: "Sales",
  icon: "📈",
  blurb: "Daily sales, trends, slow days and events",
  accent: "aqua",
  status: "live",
  levels: { use: "Log daily sales and see the trends", manage: "Also delete days and paste in past days" },
  load: () => import("./index.js"),
};
