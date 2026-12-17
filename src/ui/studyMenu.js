/**
 * Studly Study Menu Drawer:
 * 1. Study Plan Organizer (with 1-click "Load to Tomato")
 * 2. Study Material File Uploader (multi-file upload, drag/drop, preview)
 * 3. Quick Scratchpad Notes (auto-saved)
 * 4. Flashcard Active Recall Deck
 * 5. Session Streak & Focus Stats
 * 6. Studly Routine Decider
 * 7. Zen Mode (Distraction-Free toggle)
 * 8. Break Activity Suggester
 * 9. Exam Countdown Tracker
 * 10. Daily Focus Goal Progress
 * 11. Background Clock 12h/24h & Opacity Control
 * 12. Export Study Summary (.md)
 */
export function initStudyMenu({ hero, onToggleZen, onClockConfig }) {
  const style = document.createElement("style");
  style.textContent = `
    .study-menu-btn {
      position: fixed;
      top: 22px;
      left: 24px;
      z-index: 20;
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 15px;
      border-radius: 999px;
      background: rgba(18, 17, 15, 0.76);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #f4f1ea;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
    }
    .study-menu-btn:hover { background: rgba(34, 32, 29, 0.88); }
    .study-drawer {
      position: fixed;
      top: 66px;
      left: 24px;
      bottom: 78px;
      width: 390px;
      max-width: calc(100vw - 48px);
      z-index: 25;
      background: rgba(16, 17, 20, 0.90);
      backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 16px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      display: none;
      flex-direction: column;
      overflow: hidden;
      color: #f3f0ea;
      font-size: 13px;
    }
    .study-drawer.open { display: flex; }
    .sd-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      padding: 10px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.03);
    }
    .sd-tab {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: #9aa2ad;
      padding: 7px 6px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .sd-tab.active {
      background: rgba(212, 43, 35, 0.22);
      border-color: rgba(212, 43, 35, 0.65);
      color: #fff;
    }
    .sd-body {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .sd-pane { display: none; flex-direction: column; gap: 14px; }
    .sd-pane.active { display: flex; }
    .sd-card {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 11px;
      padding: 12px;
    }
    .sd-title {
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #cbd1da;
    }
    .sd-row { display: flex; gap: 6px; align-items: center; }
    .sd-input, .sd-select, .sd-textarea {
      width: 100%;
      background: rgba(10, 11, 13, 0.75);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 8px;
      color: #f4f1ea;
      padding: 7px 10px;
      font-size: 12px;
      font-family: inherit;
      outline: none;
    }
    .sd-input:focus, .sd-textarea:focus { border-color: #d42b23; }
    .sd-btn {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
      border-radius: 8px;
      padding: 7px 11px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .sd-btn:hover { background: rgba(255, 255, 255, 0.15); }
    .sd-btn.primary {
      background: #d42b23;
      border-color: #d42b23;
    }
    .sd-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
      margin-top: 8px;
    }
    .sd-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      background: rgba(0, 0, 0, 0.25);
      border: 1px solid rgba(255, 255, 255, 0.07);
    }
    .sd-item.done span.sd-item-title {
      text-decoration: line-through;
      opacity: 0.55;
    }
    .drop-zone {
      border: 1.5px dashed rgba(255, 255, 255, 0.24);
      border-radius: 10px;
      padding: 16px 12px;
      text-align: center;
      color: #b7bec8;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.02);
    }
    .drop-zone.dragover {
      border-color: #d42b23;
      background: rgba(212, 43, 35, 0.12);
    }
    .flashcard {
      padding: 16px 12px;
      border-radius: 10px;
      background: rgba(212, 43, 35, 0.12);
      border: 1px solid rgba(212, 43, 35, 0.35);
      text-align: center;
      cursor: pointer;
      min-height: 76px;
      display: grid;
      place-items: center;
      font-weight: 500;
    }
    .progress-bar {
      height: 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.1);
      overflow: hidden;
      margin-top: 6px;
    }
    .progress-fill {
      height: 100%;
      background: #d42b23;
      width: 0%;
      transition: width 0.25s ease;
    }
    .zen-hidden { display: none !important; }
  `;
  document.head.appendChild(style);

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "study-menu-btn";
  toggleBtn.className = "study-menu-btn";
  toggleBtn.textContent = "Study Menu";
  document.body.appendChild(toggleBtn);

  const drawer = document.createElement("aside");
  drawer.id = "study-drawer";
  drawer.className = "study-drawer";
  drawer.innerHTML = `
    <div class="sd-tabs">
      <button class="sd-tab active" data-pane="plan">Plan</button>
      <button class="sd-tab" data-pane="materials">Materials</button>
      <button class="sd-tab" data-pane="tools">Tools</button>
      <button class="sd-tab" data-pane="stats">Stats</button>
    </div>
    <div class="sd-body">
      <!-- PANE 1: STUDY PLAN & ROUTINE DECIDER -->
      <div class="sd-pane active" id="pane-plan">
        <div class="sd-card">
          <h3 class="sd-title">1. Study Plan Organizer</h3>
          <div class="sd-row">
            <input class="sd-input" id="task-title" type="text" placeholder="Task (e.g. Calculus Ch. 4)" />
            <select class="sd-select" id="task-mins" style="width: 82px;">
              <option value="15">15m</option>
              <option value="25" selected>25m</option>
              <option value="45">45m</option>
              <option value="60">60m</option>
            </select>
            <button class="sd-btn primary" id="add-task-btn">Add</button>
          </div>
          <div class="sd-list" id="task-list"></div>
        </div>

        <div class="sd-card">
          <h3 class="sd-title">2. Studly Routine Decider</h3>
          <div class="sd-row" style="margin-bottom: 8px;">
            <select class="sd-select" id="energy-select">
              <option value="high">High Energy</option>
              <option value="medium" selected>Steady Energy</option>
              <option value="low">Low / Tired</option>
            </select>
            <select class="sd-select" id="subject-select">
              <option value="math">Problem Solving</option>
              <option value="reading">Dense Reading</option>
              <option value="review">Flashcard Review</option>
            </select>
          </div>
          <button class="sd-btn primary" id="decide-routine-btn" style="width: 100%;">Decide &amp; Set Tomato</button>
          <div id="decided-output" style="margin-top: 8px; color: #cbd1da; font-size: 12px;"></div>
        </div>

        <div class="sd-card">
          <h3 class="sd-title">3. Exam Countdown</h3>
          <div class="sd-row">
            <input class="sd-input" id="exam-name" type="text" placeholder="Exam / Deadline" />
            <input class="sd-input" id="exam-date" type="date" style="width: 132px;" />
            <button class="sd-btn" id="save-exam-btn">Set</button>
          </div>
          <div id="exam-status" style="margin-top: 8px; color: #f7b2a8; font-size: 12px;"></div>
        </div>
      </div>

      <!-- PANE 2: STUDY MATERIALS & NOTES -->
      <div class="sd-pane" id="pane-materials">
        <div class="sd-card">
          <h3 class="sd-title">4. Upload Study Materials</h3>
          <div class="drop-zone" id="material-drop">
            Click or drop PDFs, slides, images, or notes here
            <input id="material-file-input" type="file" multiple style="display: none;" />
          </div>
          <div class="sd-list" id="material-list"></div>
          <div id="material-preview" style="margin-top: 8px; font-size: 12px; color: #cbd1da;"></div>
        </div>

        <div class="sd-card">
          <h3 class="sd-title">5. Quick Study Scratchpad</h3>
          <textarea class="sd-textarea" id="scratchpad" rows="5" placeholder="Jot formulas, key ideas, or questions while the timer runs..."></textarea>
          <div style="margin-top: 6px; font-size: 11px; color: #9aa2ad;" id="note-count">0 words · Auto-saved</div>
        </div>
      </div>

      <!-- PANE 3: ACTIVE RECALL & FOCUS TOOLS -->
      <div class="sd-pane" id="pane-tools">
        <div class="sd-card">
          <h3 class="sd-title">6. Flashcard Active Recall</h3>
          <div class="flashcard" id="flashcard-box">Tap to flip</div>
          <div class="sd-row" style="margin-top: 8px; justify-content: space-between;">
            <button class="sd-btn" id="fc-prev">Prev</button>
            <button class="sd-btn" id="fc-next">Next</button>
          </div>
          <div class="sd-row" style="margin-top: 8px;">
            <input class="sd-input" id="fc-q" type="text" placeholder="Question" />
            <input class="sd-input" id="fc-a" type="text" placeholder="Answer" />
            <button class="sd-btn primary" id="fc-add">+</button>
          </div>
        </div>

        <div class="sd-card">
          <h3 class="sd-title">7. Break Activity Suggester</h3>
          <div id="break-text" style="margin-bottom: 8px; color: #d6dae0;">20-20-20 Rule: Look 20 ft away for 20 seconds.</div>
          <button class="sd-btn" id="break-next-btn" style="width: 100%;">Suggest New Break</button>
        </div>

        <div class="sd-card">
          <h3 class="sd-title">8. Zen Mode &amp; 9. Clock Display</h3>
          <div class="sd-row" style="margin-bottom: 10px;">
            <button class="sd-btn" id="zen-btn" style="flex: 1;">Toggle Zen Mode</button>
            <button class="sd-btn" id="clock-fmt-btn" style="flex: 1;">Clock: 24h</button>
          </div>
          <div class="sd-row">
            <span style="font-size: 11px; color: #9aa2ad;">Clock Opacity</span>
            <input id="clock-opacity" type="range" min="0.08" max="0.65" step="0.02" value="0.34" style="flex: 1; accent-color: #d42b23;" />
          </div>
        </div>
      </div>

      <!-- PANE 4: STATS & EXPORT -->
      <div class="sd-pane" id="pane-stats">
        <div class="sd-card">
          <h3 class="sd-title">10. Daily Focus Goal &amp; 11. Streak</h3>
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
            <span id="goal-summary">0 / 4 Pomodoros today</span>
            <span id="streak-badge" style="color: #8ee09a;">Streak: 1 day</span>
          </div>
          <div class="progress-bar"><div class="progress-fill" id="goal-fill"></div></div>
          <div class="sd-row" style="margin-top: 10px;">
            <span style="font-size: 12px; color: #9aa2ad;">Daily Target:</span>
            <select class="sd-select" id="daily-goal-select" style="width: 90px;">
              <option value="2">2</option>
              <option value="4" selected>4</option>
              <option value="6">6</option>
              <option value="8">8</option>
            </select>
            <button class="sd-btn" id="log-pomodoro-btn">+1 Done</button>
          </div>
        </div>

        <div class="sd-card">
          <h3 class="sd-title">12. Export Study Summary</h3>
          <p style="margin: 0 0 10px; color: #9aa2ad; font-size: 12px;">
            Download a Markdown report of your study plan, notes, uploaded file list, and completed Pomodoros.
          </p>
          <button class="sd-btn primary" id="export-btn" style="width: 100%;">Download Summary (.md)</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(drawer);

  toggleBtn.addEventListener("click", () => {
    drawer.classList.toggle("open");
  });

  drawer.querySelectorAll(".sd-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      drawer.querySelectorAll(".sd-tab").forEach((t) => t.classList.remove("active"));
      drawer.querySelectorAll(".sd-pane").forEach((p) => p.classList.remove("active"));
      tab.classList.add("active");
      drawer.querySelector(`#pane-${tab.dataset.pane}`).classList.add("active");
    });
  });

  // 1. Study Plan Organizer
  const defaultTasks = [
    { id: 1, title: "Review core concepts", mins: 25, done: false },
    { id: 2, title: "Practice 5 timed problems", mins: 15, done: false }
  ];
  let tasks = JSON.parse(localStorage.getItem("studly_tasks") || "null") || defaultTasks;
  const taskListEl = drawer.querySelector("#task-list");

  function renderTasks() {
    localStorage.setItem("studly_tasks", JSON.stringify(tasks));
    taskListEl.innerHTML = "";
    for (const t of tasks) {
      const row = document.createElement("div");
      row.className = `sd-item ${t.done ? "done" : ""}`;
      row.innerHTML = `
        <label style="display:flex;align-items:center;gap:8px;flex:1;cursor:pointer;">
          <input type="checkbox" ${t.done ? "checked" : ""} />
          <span class="sd-item-title">${t.title} (${t.mins}m)</span>
        </label>
        <button class="sd-btn" data-load="${t.mins}">Load</button>
        <button class="sd-btn" data-del="${t.id}">&times;</button>
      `;
      row.querySelector("input").addEventListener("change", (e) => {
        t.done = e.target.checked;
        renderTasks();
      });
      row.querySelector("[data-load]").addEventListener("click", () => {
        hero.convertToPomodoro(t.mins);
      });
      row.querySelector("[data-del]").addEventListener("click", () => {
        tasks = tasks.filter((x) => x.id !== t.id);
        renderTasks();
      });
      taskListEl.appendChild(row);
    }
  }
  renderTasks();

  drawer.querySelector("#add-task-btn").addEventListener("click", () => {
    const titleEl = drawer.querySelector("#task-title");
    const minsEl = drawer.querySelector("#task-mins");
    const title = titleEl.value.trim();
    if (!title) return;
    tasks.push({ id: Date.now(), title, mins: Number(minsEl.value), done: false });
    titleEl.value = "";
    renderTasks();
  });

  // 2. Routine Decider
  drawer.querySelector("#decide-routine-btn").addEventListener("click", () => {
    const energy = drawer.querySelector("#energy-select").value;
    const subj = drawer.querySelector("#subject-select").value;
    let mins = 25;
    let msg = "25m Focus + 5m Break";
    if (energy === "high" && subj === "reading") { mins = 45; msg = "45m Deep Read + 10m Synthesis"; }
    else if (energy === "low") { mins = 15; msg = "15m Gentle Sprint + 5m Walk"; }
    else if (subj === "math") { mins = 30; msg = "30m Problem Block + 5m Check"; }
    hero.convertToPomodoro(mins);
    drawer.querySelector("#decided-output").textContent = `Recommended: ${msg} (Tomato set to ${mins}m)`;
  });

  // 3. Exam Countdown
  const examStatus = drawer.querySelector("#exam-status");
  function renderExam() {
    const saved = JSON.parse(localStorage.getItem("studly_exam") || "null");
    if (!saved || !saved.date) {
      examStatus.textContent = "No exam set yet.";
      return;
    }
    const diff = Math.ceil((new Date(saved.date) - new Date()) / (1000 * 60 * 60 * 24));
    examStatus.textContent = diff >= 0
      ? `${saved.name || "Exam"}: ${diff} day(s) remaining`
      : `${saved.name || "Exam"}: passed`;
  }
  renderExam();
  drawer.querySelector("#save-exam-btn").addEventListener("click", () => {
    const name = drawer.querySelector("#exam-name").value.trim() || "Upcoming Exam";
    const date = drawer.querySelector("#exam-date").value;
    if (!date) return;
    localStorage.setItem("studly_exam", JSON.stringify({ name, date }));
    renderExam();
  });

  // 4. Upload Study Materials
  const materials = [];
  const dropZone = drawer.querySelector("#material-drop");
  const fileInput = drawer.querySelector("#material-file-input");
  const matList = drawer.querySelector("#material-list");
  const matPreview = drawer.querySelector("#material-preview");

  function handleFiles(fileList) {
    for (const file of fileList) {
      materials.push({ id: Date.now() + Math.random(), file, name: file.name, size: file.size });
    }
    renderMaterials();
  }

  function renderMaterials() {
    matList.innerHTML = "";
    for (const m of materials) {
      const kb = Math.max(1, Math.round(m.size / 1024));
      const row = document.createElement("div");
      row.className = "sd-item";
      row.innerHTML = `
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">${m.name} (${kb} KB)</span>
        <button class="sd-btn" data-open>Open</button>
        <button class="sd-btn" data-rm>&times;</button>
      `;
      row.querySelector("[data-open]").addEventListener("click", () => {
        if (m.file.type.startsWith("text/") || /\.(md|txt|csv|json)$/i.test(m.name)) {
          m.file.text().then((txt) => {
            matPreview.textContent = txt.slice(0, 260) + (txt.length > 260 ? "…" : "");
          });
        } else if (m.file.type.startsWith("image/")) {
          const url = URL.createObjectURL(m.file);
          matPreview.innerHTML = `<img src="${url}" style="max-width:100%;border-radius:8px;margin-top:4px;" />`;
        } else {
          matPreview.textContent = `Loaded "${m.name}" (${m.file.type || "study file"}, ${kb} KB)`;
        }
      });
      row.querySelector("[data-rm]").addEventListener("click", () => {
        const idx = materials.indexOf(m);
        if (idx >= 0) materials.splice(idx, 1);
        renderMaterials();
      });
      matList.appendChild(row);
    }
  }

  dropZone.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => handleFiles(e.target.files));
  dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("dragover"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    handleFiles(e.dataTransfer.files);
  });

  // 5. Scratchpad
  const pad = drawer.querySelector("#scratchpad");
  const countEl = drawer.querySelector("#note-count");
  pad.value = localStorage.getItem("studly_notes") || "";
  const updateCount = () => {
    const words = pad.value.trim() ? pad.value.trim().split(/\s+/).length : 0;
    countEl.textContent = `${words} word(s) · Auto-saved`;
  };
  updateCount();
  pad.addEventListener("input", () => {
    localStorage.setItem("studly_notes", pad.value);
    updateCount();
  });

  // 6. Flashcards
  const cards = [
    { q: "What is the Pomodoro Technique?", a: "25m focused sprint + 5m break cycle." },
    { q: "40 Hz Gamma waves support?", a: "Cognitive focus & working memory." }
  ];
  let fcIndex = 0;
  let fcFlipped = false;
  const fcBox = drawer.querySelector("#flashcard-box");
  function renderCard() {
    const c = cards[fcIndex];
    fcBox.textContent = fcFlipped ? `A: ${c.a}` : `Q: ${c.q}`;
  }
  renderCard();
  fcBox.addEventListener("click", () => { fcFlipped = !fcFlipped; renderCard(); });
  drawer.querySelector("#fc-prev").addEventListener("click", () => { fcIndex = (fcIndex - 1 + cards.length) % cards.length; fcFlipped = false; renderCard(); });
  drawer.querySelector("#fc-next").addEventListener("click", () => { fcIndex = (fcIndex + 1) % cards.length; fcFlipped = false; renderCard(); });
  drawer.querySelector("#fc-add").addEventListener("click", () => {
    const q = drawer.querySelector("#fc-q").value.trim();
    const a = drawer.querySelector("#fc-a").value.trim();
    if (!q || !a) return;
    cards.push({ q, a });
    fcIndex = cards.length - 1;
    fcFlipped = false;
    drawer.querySelector("#fc-q").value = "";
    drawer.querySelector("#fc-a").value = "";
    renderCard();
  });

  // 7. Break Suggester
  const breaks = [
    "20-20-20 Rule: Look 20 ft away for 20 seconds.",
    "Drink a full glass of water and roll your shoulders.",
    "Stand up and stretch your back & wrists for 2 minutes.",
    "Take 5 slow box breaths (4s in, 4s hold, 4s out)."
  ];
  let bIdx = 0;
  drawer.querySelector("#break-next-btn").addEventListener("click", () => {
    bIdx = (bIdx + 1) % breaks.length;
    drawer.querySelector("#break-text").textContent = breaks[bIdx];
  });

  // 8 & 9. Zen Mode & Clock Display
  let zen = false;
  drawer.querySelector("#zen-btn").addEventListener("click", () => {
    zen = !zen;
    onToggleZen?.(zen);
  });
  let is24h = true;
  const fmtBtn = drawer.querySelector("#clock-fmt-btn");
  fmtBtn.addEventListener("click", () => {
    is24h = !is24h;
    fmtBtn.textContent = is24h ? "Clock: 24h" : "Clock: 12h";
    onClockConfig?.({ is24h });
  });
  drawer.querySelector("#clock-opacity").addEventListener("input", (e) => {
    onClockConfig?.({ opacity: Number(e.target.value) });
  });

  // 10 & 11. Daily Goal & Streak
  let doneCount = Number(localStorage.getItem("studly_done") || "0");
  let dailyGoal = Number(localStorage.getItem("studly_goal") || "4");
  const goalSel = drawer.querySelector("#daily-goal-select");
  goalSel.value = String(dailyGoal);

  function renderStats() {
    localStorage.setItem("studly_done", String(doneCount));
    localStorage.setItem("studly_goal", String(dailyGoal));
    drawer.querySelector("#goal-summary").textContent = `${doneCount} / ${dailyGoal} Pomodoros today`;
    const pct = Math.min(100, Math.round((doneCount / Math.max(1, dailyGoal)) * 100));
    drawer.querySelector("#goal-fill").style.width = `${pct}%`;
  }
  renderStats();

  goalSel.addEventListener("change", () => {
    dailyGoal = Number(goalSel.value);
    renderStats();
  });
  drawer.querySelector("#log-pomodoro-btn").addEventListener("click", () => {
    doneCount += 1;
    renderStats();
  });

  // 12. Export Summary
  drawer.querySelector("#export-btn").addEventListener("click", () => {
    const md = [
      "# Studly Study Session Summary",
      `Completed Pomodoros: ${doneCount} / ${dailyGoal}`,
      "",
      "## Study Plan",
      ...tasks.map((t) => `- [${t.done ? "x" : " "}] ${t.title} (${t.mins}m)`),
      "",
      "## Uploaded Materials",
      ...(materials.length ? materials.map((m) => `- ${m.name}`) : ["- None"]),
      "",
      "## Notes",
      pad.value || "(empty)"
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "studly-summary.md";
    a.click();
  });

  return {
    incrementDone: () => { doneCount += 1; renderStats(); }
  };
}
