// ===== Tool registry =====
// Every tile on the home screen comes from this list.
// To add a new tool:
//   1. Make a folder hub/tools/<id>/ with manifest.js (copy one of the others) and index.js
//      (index.js exports mount(el, ctx) — see tools/README.md).
//   2. Add one import line below.
//   3. Deploy. The tool appears in Admin → Roles & Access, hidden from everyone
//      until you give a role (or a person) access.
import tv from "./tv/manifest.js";
import checklists from "./checklists/manifest.js";
import quests from "./quests/manifest.js";
import inventory from "./inventory/manifest.js";
import sales from "./sales/manifest.js";
import menus from "./menus/manifest.js";
import reels from "./reels/manifest.js";
import suggestions from "./suggestions/manifest.js";
import knowledge from "./knowledge/manifest.js";
import admin from "./admin/manifest.js";

// Shelved for now (folder kept): ./complaints
export const TOOLS = [tv, checklists, quests, inventory, sales, menus, reels, knowledge, suggestions, admin];
