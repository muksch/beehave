import { Game } from "./game.js";

// Jednoduchý bootstrap: najde prvky v DOM a spustí hru.
const canvas = document.getElementById("gameCanvas");
const hud = {
  nectarCount: document.getElementById("nectarCount"),
  hiveCount: document.getElementById("hiveCount"),
  incomeRate: document.getElementById("incomeRate"),
  hiveCost: document.getElementById("hiveCost"),
  storedHoney: document.getElementById("storedHoney"),
  buffStatus: document.getElementById("buffStatus"),
};

// Hra se stará o vlastní smyčku kreslení i výpočty.
// Tady pouze vytvoříme instanci. Není třeba nic dalšího.
new Game(canvas, hud);
