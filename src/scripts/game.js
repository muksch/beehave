const CONFIG = {
  cols: 12,
  rows: 7,
  tileSize: 64, // ponecháme pro kapacity/ukazatele, ale souřadnice řídí isoW/isoH
  isoW: 96,
  isoH: 52,
  hiveBaseCost: 10,
  upgradeBaseCost: 8,
  hiveBaseIncome: 2, // nektar za sekundu na úroveň
  upgradeIncomeBonus: 1.4,
  storageBase: 20,
  storagePerLevel: 12,
  maxLevel: 6,
  abilities: {
    harvest: { cost: 0, cooldown: 0, duration: 0 },
    boost: { cost: 15, cooldown: 25, duration: 20, label: "Produkce +50%" },
    discount: { cost: 15, cooldown: 30, duration: 20, label: "Sleva na stavbu" },
    auto: { cost: 12, cooldown: 25, duration: 10, label: "Auto sběr" },
  },
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

class Garden {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.cells = new Array(cols * rows).fill(null).map(() => ({ hive: null }));
  }

  index(col, row) {
    return row * this.cols + col;
  }

  getCell(col, row) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return null;
    return this.cells[this.index(col, row)];
  }
}

class Beehive {
  constructor(col, row) {
    this.col = col;
    this.row = row;
    this.level = 1;
    this.stored = 0; // med čekající na ruční/auto sběr
  }

  incomePerSecond() {
    return CONFIG.hiveBaseIncome * Math.pow(CONFIG.upgradeIncomeBonus, this.level - 1);
  }

  storageCap() {
    return CONFIG.storageBase + this.level * CONFIG.storagePerLevel;
  }
}

export class Game {
  constructor(canvas, hud) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.hud = hud;
    this.garden = new Garden(CONFIG.cols, CONFIG.rows);
    this.origin = { x: canvas.width / 2, y: 60 }; // izometrický původ mřížky

    this.state = {
      nectar: 30,
      autoCollectUntil: 0,
      boostUntil: 0,
      discountUntil: 0,
      abilityCooldowns: {
        harvest: 0,
        boost: 0,
        discount: 0,
        auto: 0,
      },
      isPaused: false,
      lastTime: performance.now(),
      time: performance.now(),
      hover: null,
    };

    this.handleClick = this.handleClick.bind(this);
    this.handleMove = this.handleMove.bind(this);
    this.handleTogglePause = this.handleTogglePause.bind(this);
    this.handleAbilityClick = this.handleAbilityClick.bind(this);

    this.init();
  }

  init() {
    this.canvas.addEventListener("click", this.handleClick);
    this.canvas.addEventListener("mousemove", this.handleMove);
    window.addEventListener("keydown", this.handleTogglePause);
    document.querySelectorAll(".ability").forEach((btn) => {
      btn.addEventListener("click", this.handleAbilityClick);
    });
    requestAnimationFrame((time) => this.gameLoop(time));
  }

  handleMove(event) {
    const { col, row } = this.eventToGrid(event);
    this.state.hover = this.garden.getCell(col, row) ? { col, row } : null;
  }

  handleClick(event) {
    const { col, row } = this.eventToGrid(event);
    const cell = this.garden.getCell(col, row);
    if (!cell) return;

    if (cell.hive && !event.shiftKey) {
      this.harvestHive(cell.hive);
      return;
    }

    if (cell.hive && event.shiftKey) {
      this.upgradeHive(cell.hive);
    } else {
      this.placeHive(col, row);
    }
  }

  handleTogglePause(event) {
    if (event.code === "Space") {
      this.state.isPaused = !this.state.isPaused;
    }
  }

  eventToGrid(event) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const x = (event.clientX - rect.left) * scaleX;
    const y = (event.clientY - rect.top) * scaleY;
    const dx = x - this.origin.x;
    const dy = y - this.origin.y;
    const isoW = CONFIG.isoW;
    const isoH = CONFIG.isoH;

    // Inverze izometrických souřadnic
    const col = Math.floor((dx / (isoW / 2) + dy / (isoH / 2)) / 2);
    const row = Math.floor((dy / (isoH / 2) - dx / (isoW / 2)) / 2);
    return { col, row };
  }

  hiveCost() {
    const base = CONFIG.hiveBaseCost + this.hiveCount() * 3;
    return Math.max(1, Math.floor(base * this.costMultiplier()));
  }

  upgradeCost(hive) {
    return Math.floor(CONFIG.upgradeBaseCost * Math.pow(1.6, hive.level));
  }

  placeHive(col, row) {
    const cost = this.hiveCost();
    if (this.state.nectar < cost) return;
    this.state.nectar -= cost;
    const hive = new Beehive(col, row);
    this.garden.getCell(col, row).hive = hive;
  }

  upgradeHive(hive) {
    if (hive.level >= CONFIG.maxLevel) return;
    const cost = this.upgradeCost(hive);
    if (this.state.nectar < cost) return;
    hive.level = clamp(hive.level + 1, 1, CONFIG.maxLevel);
    this.state.nectar -= cost;
  }

  hiveCount() {
    return this.garden.cells.filter((c) => c.hive).length;
  }

  harvestHive(hive) {
    if (!hive) return;
    const harvested = Math.floor(hive.stored);
    if (harvested <= 0) return;
    hive.stored -= harvested;
    this.state.nectar += harvested;
  }

  harvestAll() {
    let total = 0;
    for (const cell of this.garden.cells) {
      if (!cell.hive) continue;
      const harvested = Math.floor(cell.hive.stored);
      cell.hive.stored -= harvested;
      total += harvested;
    }
    this.state.nectar += total;
  }

  costMultiplier() {
    return this.state.discountUntil > performance.now() ? 0.6 : 1;
  }

  incomeMultiplier() {
    let mult = 1;
    if (this.state.boostUntil > performance.now()) mult += 0.5;
    return mult;
  }

  autoCollectActive() {
    return this.state.autoCollectUntil > performance.now();
  }

  totalIncome() {
    return this.garden.cells.reduce((sum, cell) => {
      if (!cell.hive) return sum;
      return sum + cell.hive.incomePerSecond() * this.incomeMultiplier();
    }, 0);
  }

  collectHoney(dt) {
    for (const cell of this.garden.cells) {
      if (!cell.hive) continue;
      const income = cell.hive.incomePerSecond() * this.incomeMultiplier();
      cell.hive.stored = Math.min(cell.hive.storageCap(), cell.hive.stored + income * dt);

      // Auto sběr, pokud je aktivní schopnost
      if (this.autoCollectActive() && cell.hive.stored >= 1) {
        const harvest = Math.floor(cell.hive.stored);
        this.state.nectar += harvest;
        cell.hive.stored -= harvest;
      }
    }
  }

  handleAbilityClick(event) {
    const id = event.currentTarget.dataset.id;
    const now = performance.now();
    const ability = CONFIG.abilities[id];
    if (!ability) return;
    if (this.state.abilityCooldowns[id] > now) return;
    if (this.state.nectar < ability.cost) return;

    this.state.nectar -= ability.cost;
    const setCooldown = () => {
      this.state.abilityCooldowns[id] = now + ability.cooldown * 1000;
    };

    switch (id) {
      case "harvest":
        this.harvestAll();
        setCooldown();
        break;
      case "boost":
        this.state.boostUntil = now + ability.duration * 1000;
        setCooldown();
        break;
      case "discount":
        this.state.discountUntil = now + ability.duration * 1000;
        setCooldown();
        break;
      case "auto":
        this.state.autoCollectUntil = now + ability.duration * 1000;
        this.harvestAll();
        setCooldown();
        break;
      default:
        break;
    }
  }

  gameLoop(time) {
    const dt = (time - this.state.lastTime) / 1000;
    this.state.lastTime = time;
    this.state.time = time;

    if (!this.state.isPaused) {
      this.collectHoney(dt);
    }

    this.draw();
    this.updateHud();

    requestAnimationFrame((next) => this.gameLoop(next));
  }

  draw() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawGround();
    this.drawGrid();
    this.drawHives();
    this.drawHover();
    this.drawBanner();
  }

  drawGround() {
    const { ctx } = this;
    const grad = ctx.createLinearGradient(0, 0, this.canvas.width, this.canvas.height);
    grad.addColorStop(0, "#0e1626");
    grad.addColorStop(1, "#0b111f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // jemný šum pro texturu
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = "rgba(255,255,255,0.03)";
      const size = Math.random() * 2 + 1;
      ctx.fillRect(Math.random() * this.canvas.width, Math.random() * this.canvas.height, size, size);
    }
  }

  drawGrid() {
    const { ctx } = this;
    const isoW = CONFIG.isoW;
    const isoH = CONFIG.isoH;
    ctx.lineWidth = 1;

    for (let r = 0; r < CONFIG.rows; r++) {
      for (let c = 0; c < CONFIG.cols; c++) {
        const { x, y } = this.gridToScreen(c, r);

        // základní diamant
        const gradient = ctx.createLinearGradient(x, y - isoH / 2, x, y + isoH / 2);
        gradient.addColorStop(0, "rgba(20, 30, 45, 0.9)");
        gradient.addColorStop(1, "rgba(14, 20, 32, 0.9)");
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(x, y - isoH / 2);
        ctx.lineTo(x + isoW / 2, y);
        ctx.lineTo(x, y + isoH / 2);
        ctx.lineTo(x - isoW / 2, y);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "rgba(255,255,255,0.05)";
        ctx.stroke();

        // stín hrany dolů
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.beginPath();
        ctx.moveTo(x - isoW / 2, y);
        ctx.lineTo(x, y + isoH / 2);
        ctx.lineTo(x, y + isoH / 2 + 6);
        ctx.closePath();
        ctx.fill();

        // světlo nahoře
        ctx.fillStyle = "rgba(246, 181, 69, 0.05)";
        ctx.beginPath();
        ctx.moveTo(x, y - isoH / 2);
        ctx.lineTo(x + isoW / 2, y);
        ctx.lineTo(x, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  drawHives() {
    const { ctx } = this;
    for (const cell of this.garden.cells) {
      if (!cell.hive) continue;
      const { col, row, level } = cell.hive;
      const { x, y } = this.gridToScreen(col, row);

      // těleso úlu (pseudo 3D hranol)
      const height = 36 + level * 2;
      const isoW = CONFIG.isoW * 0.6;
      const isoH = CONFIG.isoH * 0.6;

      ctx.save();
      ctx.translate(x, y - isoH / 2 - height / 2);
      ctx.shadowColor = "rgba(246, 181, 69, 0.35)";
      ctx.shadowBlur = 18;

      // pravá strana
      ctx.fillStyle = "#dba645";
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(isoW / 2, height / 2 + isoH / 2);
      ctx.lineTo(isoW / 2, -height / 2 + isoH / 2);
      ctx.lineTo(0, -height / 2);
      ctx.closePath();
      ctx.fill();

      // levá strana
      ctx.fillStyle = "#c99236";
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(-isoW / 2, height / 2 + isoH / 2);
      ctx.lineTo(-isoW / 2, -height / 2 + isoH / 2);
      ctx.lineTo(0, -height / 2);
      ctx.closePath();
      ctx.fill();

      // horní kryt
      ctx.fillStyle = "#ffdf6b";
      ctx.beginPath();
      ctx.moveTo(0, -height / 2);
      ctx.lineTo(isoW / 2, -height / 2 + isoH / 2);
      ctx.lineTo(0, -height / 2 + isoH);
      ctx.lineTo(-isoW / 2, -height / 2 + isoH / 2);
      ctx.closePath();
      ctx.fill();

      // rám a štítek
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = "#0a101b";
      ctx.font = "700 13px 'Space Grotesk', system-ui";
      ctx.textAlign = "center";
      ctx.fillText(`Lv ${level}`, 0, 4);
      ctx.restore();

      // včelí roj okolo víka
      this.drawBees(x, y - isoH / 2 - height / 2, level, col, row);

      // ukazatel skladu medu pod úlem
      const ratio = cell.hive.storageCap() > 0 ? cell.hive.stored / cell.hive.storageCap() : 0;
      const barW = CONFIG.isoW * 0.7;
      const barH = 8;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(x - barW / 2, y + isoH * 0.35, barW, barH);
      ctx.fillStyle = "#f0c14b";
      ctx.fillRect(x - barW / 2, y + isoH * 0.35, barW * ratio, barH);
    }
  }

  drawBees(cx, cy, level, col, row) {
    const { ctx } = this;
    const t = this.state.time / 1000;
    const bees = 2 + level;
    for (let i = 0; i < bees; i++) {
      const angle = t * (1.2 + i * 0.1) + i + col * 0.3 + row * 0.4;
      const radius = 12 + i * 1.8;
      const bx = cx + Math.cos(angle) * radius;
      const by = cy + Math.sin(angle * 1.3) * (radius * 0.6);
      ctx.fillStyle = "rgba(255, 223, 107, 0.95)";
      ctx.beginPath();
      ctx.arc(bx, by, 3.5 + (i % 2), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  gridToScreen(col, row) {
    const x = this.origin.x + (col - row) * (CONFIG.isoW / 2);
    const y = this.origin.y + (col + row) * (CONFIG.isoH / 2);
    return { x, y };
  }

  drawHover() {
    if (!this.state.hover) return;
    const { col, row } = this.state.hover;
    const { ctx } = this;
    const { x, y } = this.gridToScreen(col, row);
    const isoW = CONFIG.isoW;
    const isoH = CONFIG.isoH;
    ctx.fillStyle = "rgba(246, 181, 69, 0.12)";
    ctx.beginPath();
    ctx.moveTo(x, y - isoH / 2);
    ctx.lineTo(x + isoW / 2, y);
    ctx.lineTo(x, y + isoH / 2);
    ctx.lineTo(x - isoW / 2, y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(246, 181, 69, 0.7)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  drawBanner() {
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.fillRect(12, 12, 250, 60);
    ctx.strokeRect(12, 12, 250, 60);

    ctx.fillStyle = "#e8ecf3";
    ctx.font = "700 14px 'Space Grotesk', system-ui";
    ctx.textBaseline = "top";
    const status = this.state.isPaused ? "Pauza (mezerník)" : "Běží (mezerník)";
    ctx.fillText(status, 24, 24);

    const buffs = [];
    if (this.state.boostUntil > performance.now()) buffs.push("Boost");
    if (this.state.discountUntil > performance.now()) buffs.push("Sleva");
    if (this.state.autoCollectUntil > performance.now()) buffs.push("Auto-sběr");
    ctx.fillStyle = "#9cabc8";
    ctx.font = "12px 'Space Grotesk', system-ui";
    ctx.fillText(buffs.length ? `Buffy: ${buffs.join(", ")}` : "Buffy: žádné", 24, 44);
    ctx.restore();
  }

  updateHud() {
    const { nectarCount, hiveCount, incomeRate, hiveCost, storedHoney, buffStatus } = this.hud;
    nectarCount.textContent = Math.floor(this.state.nectar);
    hiveCount.textContent = this.hiveCount();
    incomeRate.textContent = `${this.totalIncome().toFixed(1)} / s`;
    hiveCost.textContent = this.hiveCost();
    storedHoney.textContent = Math.floor(
      this.garden.cells.reduce((sum, cell) => sum + (cell.hive ? cell.hive.stored : 0), 0)
    );

    if (buffStatus) {
      const now = performance.now();
      const active = [];
      if (this.state.boostUntil > now) active.push(`Boost ${Math.ceil((this.state.boostUntil - now) / 1000)}s`);
      if (this.state.discountUntil > now)
        active.push(`Sleva ${Math.ceil((this.state.discountUntil - now) / 1000)}s`);
      if (this.state.autoCollectUntil > now)
        active.push(`Auto-sběr ${Math.ceil((this.state.autoCollectUntil - now) / 1000)}s`);
      buffStatus.textContent = active.length ? active.join(" | ") : "Připraveno";
    }

    this.updateAbilityButtons();
  }

  updateAbilityButtons() {
    document.querySelectorAll(".ability").forEach((btn) => {
      const id = btn.dataset.id;
      const ability = CONFIG.abilities[id];
      const now = performance.now();
      const cooldownLeft = Math.max(0, Math.ceil((this.state.abilityCooldowns[id] - now) / 1000));
      const activeLeft =
        id === "boost"
          ? Math.max(0, Math.ceil((this.state.boostUntil - now) / 1000))
          : id === "discount"
          ? Math.max(0, Math.ceil((this.state.discountUntil - now) / 1000))
          : id === "auto"
          ? Math.max(0, Math.ceil((this.state.autoCollectUntil - now) / 1000))
          : 0;

      const parts = [];
      if (activeLeft > 0) parts.push(`Aktivní ${activeLeft}s`);
      if (cooldownLeft > 0) parts.push(`CD ${cooldownLeft}s`);
      const suffix = parts.length ? ` (${parts.join(" | ")})` : "";

      btn.disabled = cooldownLeft > 0 || this.state.nectar < ability.cost;
      btn.innerHTML = `${btn.dataset.label || btn.textContent.split("(")[0].trim()}${suffix}<small>Cena ${ability.cost} | CD ${ability.cooldown}s</small>`;
    });
  }
}

export { CONFIG };
