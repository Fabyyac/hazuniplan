(() => {
  "use strict";

  const DB_NAME = "hazuni-plan";
  const DB_VERSION = 1;
  const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const SHORT_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const WEEKDAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
  const WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const state = { db: null, user: null, activities: [], page: "dashboard", date: new Date(), calendarView: "Mês", planningType: "Todos", historyFilters: { from: "", to: "", category: "" }, authMode: "login", toastTimer: null, dateTimer: null };
  const todayKey = () => dateKey(new Date());
  const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const safeDate = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
  const formatDateForInput = (key) => key && /^\d{4}-\d{2}-\d{2}$/.test(key) ? `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}` : "";
  const parseInputDate = (value) => {
    const match = String(value).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return "";
    const day = Number(match[1]), month = Number(match[2]), year = Number(match[3]);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? dateKey(date) : "";
  };
  const formatDate = (date, options = { day: "numeric", month: "long", year: "numeric" }) => new Intl.DateTimeFormat("pt-BR", options).format(date);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const statusClass = (status) => status === "Realizada" ? "badge-realizada" : status === "Em andamento" ? "badge-andamento" : "badge-agendada";
  const sortActivities = (items) => [...items].sort((a, b) => a.date.localeCompare(b.date) || (a.start || "99:99").localeCompare(b.start || "99:99"));

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("users")) db.createObjectStore("users", { keyPath: "email" });
        if (!db.objectStoreNames.contains("activities")) {
          const activities = db.createObjectStore("activities", { keyPath: "id" });
          activities.createIndex("userId", "userId", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Não foi possível abrir o banco de dados."));
    });
  }

  function storeRequest(storeName, mode, action) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, mode);
      const request = action(tx.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Não foi possível acessar seus dados."));
      tx.onabort = () => reject(tx.error || new Error("A operação não pôde ser concluída."));
    });
  }

  const getUser = (email) => storeRequest("users", "readonly", (store) => store.get(email));
  const saveUser = (user) => storeRequest("users", "readwrite", (store) => store.put(user));
  const getUserActivities = () => new Promise((resolve, reject) => {
    const tx = state.db.transaction("activities", "readonly");
    const request = tx.objectStore("activities").index("userId").getAll(state.user.email);
    request.onsuccess = () => resolve(sortActivities(request.result));
    request.onerror = () => reject(request.error || new Error("Não foi possível carregar as atividades."));
  });
  const saveActivity = (activity) => storeRequest("activities", "readwrite", (store) => store.put(activity));
  const removeActivity = (id) => storeRequest("activities", "readwrite", (store) => store.delete(id));

  function randomSalt() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function hashPassword(password, salt) {
    const saltBytes = new Uint8Array(salt.match(/.{2}/g).map((part) => parseInt(part, 16)));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const digest = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: 120000 }, key, 256);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function registerServiceWorker() {
    if (!window.isSecureContext || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.error("Não foi possível registrar o modo offline do HAZUNI PLAN.", error);
    });
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const registering = mode === "register";
    $("#name-field").classList.toggle("hidden", !registering);
    $("#password-hint").classList.toggle("hidden", !registering);
    $("#auth-title").textContent = registering ? "Vamos criar seu espaço." : "Que bom ter você de volta.";
    $("#auth-subtitle").textContent = registering ? "Comece a organizar seus planos e sua rotina." : "Entre para continuar seu planejamento.";
    $("#auth-submit").innerHTML = registering ? 'Criar minha conta <span>→</span>' : 'Entrar <span>→</span>';
    $("#auth-switch-text").textContent = registering ? "Já tem uma conta?" : "Ainda não tem uma conta?";
    $("#auth-switch").textContent = registering ? "Fazer login" : "Criar conta";
    $("#auth-password").autocomplete = registering ? "new-password" : "current-password";
    $("#auth-error").textContent = "";
    $("#auth-password").minLength = registering ? 8 : 1;
  }

  async function handleAuth(event) {
    event.preventDefault();
    const email = $("#auth-email").value.trim().toLowerCase();
    const password = $("#auth-password").value;
    const error = $("#auth-error");
    error.textContent = "";
    try {
      if (state.authMode === "register") {
        const name = $("#auth-name").value.trim();
        if (!name) { error.textContent = "Informe seu nome para continuar."; return; }
        if (password.length < 8) { error.textContent = "A senha precisa ter pelo menos 8 caracteres."; return; }
        if (await getUser(email)) { error.textContent = "Este e-mail já possui uma conta. Faça login."; return; }
        const passwordSalt = randomSalt();
        const user = { email, name, passwordSalt, passwordHash: await hashPassword(password, passwordSalt), theme: "light", createdAt: new Date().toISOString() };
        await saveUser(user);
        state.user = user;
      } else {
        const user = await getUser(email);
        if (!user || user.passwordHash !== await hashPassword(password, user.passwordSalt)) { error.textContent = "E-mail ou senha incorretos."; return; }
        state.user = user;
      }
      localStorage.setItem("hazuni-session", state.user.email);
      $("#auth-form").reset();
      await enterApp();
    } catch (err) {
      error.textContent = err.message || "Não foi possível concluir o acesso. Tente novamente.";
    }
  }

  async function enterApp() {
    state.activities = await getUserActivities();
    $("#auth-screen").classList.add("hidden");
    $("#app-shell").classList.remove("hidden");
    $("#profile-name").textContent = state.user.name;
    $("#profile-avatar").textContent = (state.user.name.trim()[0] || "H").toUpperCase();
    $("#theme-toggle").querySelector("span:nth-child(2)").textContent = state.user.theme === "dark" ? "Modo claro" : "Modo escuro";
    document.body.classList.toggle("dark", state.user.theme === "dark");
    updateTopbarDate();
    startDateClock();
    render();
  }

  function updateTopbarDate() {
    $("#topbar-date").textContent = formatDate(new Date(), { weekday: "short", day: "numeric", month: "short" });
  }

  function startDateClock() {
    if (state.dateTimer) clearInterval(state.dateTimer);
    let lastDate = todayKey();
    state.dateTimer = setInterval(() => {
      updateTopbarDate();
      const currentDate = todayKey();
      if (currentDate !== lastDate) {
        lastDate = currentDate;
        if (state.page === "dashboard") render();
      }
    }, 60_000);
  }

  function greeting() {
    const hour = new Date().getHours();
    return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  }

  function pageHeading(eyebrow, title, description, actions = "") {
    return `<div class="page-heading"><div><span class="eyebrow">${eyebrow}</span><h1>${title}</h1><p>${description}</p></div>${actions ? `<div class="heading-actions">${actions}</div>` : ""}</div>`;
  }

  function eventsFor(date) {
    return sortActivities(state.activities.filter((activity) => activity.date === date));
  }

  function activityCard(activity, extraClass = "") {
    return `<div class="timeline-event ${extraClass}" data-edit="${escapeHtml(activity.id)}"><div class="timeline-event-copy"><b>${escapeHtml(activity.name)}</b><small>${escapeHtml(activity.start || "Sem horário")}${activity.end ? ` — ${escapeHtml(activity.end)}` : ""} · ${escapeHtml(activity.type || "Atividade")}</small></div><span class="badge ${statusClass(activity.status)}">${escapeHtml(activity.status)}</span><button type="button" class="activity-delete-button" data-delete-activity="${escapeHtml(activity.id)}" aria-label="Excluir ${escapeHtml(activity.name)}">Excluir</button></div>`;
  }

  function renderDashboard() {
    const today = safeDate(todayKey());
    const todays = eventsFor(todayKey());
    const completed = todays.filter((a) => a.status === "Realizada").length;
    const pending = todays.filter((a) => a.status !== "Realizada").length;
    const completion = todays.length ? Math.round(completed / todays.length * 100) : 0;
    const upcoming = sortActivities(state.activities.filter((a) => a.date >= todayKey() && a.status !== "Realizada")).slice(0, 4);
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const weekDays = Array.from({ length: 7 }, (_, i) => { const date = new Date(weekStart); date.setDate(weekStart.getDate() + i); return date; });
    const weekEvents = state.activities.filter((a) => a.date >= dateKey(weekStart) && a.date <= dateKey(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6)));
    const weekDone = weekEvents.filter((a) => a.status === "Realizada").length;
    const monthDays = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const monthProgress = Math.round(today.getDate() / monthDays * 100);
    return `${pageHeading(`${WEEKDAYS[today.getDay()].toUpperCase()}, ${escapeHtml(formatDate(today, { day: "numeric", month: "long" }).toUpperCase())}`, `${greeting()}, ${escapeHtml(state.user.name.split(" ")[0])} <span>✦</span>`, "Seu planejamento começa com um passo de cada vez.")}<section class="welcome-panel"><div class="welcome-copy"><span class="eyebrow">SEU DIA, COM INTENÇÃO</span><h1>Planeje hoje. <span>Viva melhor.</span></h1><p>Um dia organizado deixa espaço para o que realmente importa.</p><div class="welcome-actions"><button class="button button-primary" data-action="add-today">＋ Planejar meu dia</button><button class="button button-ghost" data-goto="calendar">Ver calendário →</button></div></div><div class="welcome-date"><span class="weekday">${WEEKDAYS[today.getDay()].toUpperCase()}</span><strong>${String(today.getDate()).padStart(2, "0")}</strong><span>${MONTHS[today.getMonth()].toUpperCase()} ${today.getFullYear()}</span></div></section><section class="stats-grid"><article class="card stat-card"><div class="stat-top"><span>Atividades de hoje</span><i class="stat-icon">◷</i></div><div class="stat-value">${todays.length}</div><div class="stat-caption">${todays.length ? "No seu planejamento para hoje" : "Um bom dia para começar"}</div></article><article class="card stat-card"><div class="stat-top"><span>Concluídas</span><i class="stat-icon">✓</i></div><div class="stat-value">${completed}</div><div class="stat-caption">${completion}% do planejado para hoje</div></article><article class="card stat-card"><div class="stat-top"><span>A fazer</span><i class="stat-icon">◌</i></div><div class="stat-value">${pending}</div><div class="stat-caption">${pending ? "No seu ritmo, um passo por vez" : "Tudo em dia por aqui"}</div></article><article class="card stat-card"><div class="stat-top"><span>Esta semana</span><i class="stat-icon">▦</i></div><div class="stat-value">${weekEvents.length}</div><div class="stat-caption">${weekDone} atividade${weekDone === 1 ? "" : "s"} concluída${weekDone === 1 ? "" : "s"}</div></article></section><section class="dashboard-grid"><article class="card section-card"><div class="section-head"><div><div class="section-title">Sua semana</div><span class="section-subtitle">Uma visão leve do que vem por aí</span></div><button class="text-link" data-goto="calendar">Abrir calendário →</button></div><div class="week-strip">${weekDays.map((day) => { const key = dateKey(day); const count = eventsFor(key).length; return `<div class="week-day ${key === todayKey() ? "current" : ""} ${count ? "has-events" : ""}" data-date="${key}"><span class="week-day-name">${WEEKDAYS_SHORT[day.getDay()]}</span><span class="week-day-number">${day.getDate()}</span><i class="week-dot"></i></div>`; }).join("")}</div><div class="week-progress"><div class="progress-meta"><span>Progresso do mês</span><b>${monthProgress}% do mês decorrido</b></div><div class="progress-track"><div class="progress-fill" style="width:${monthProgress}%"></div></div></div></article><article class="card section-card"><div class="section-head"><div><div class="section-title">Próximos compromissos</div><span class="section-subtitle">O que está esperando por você</span></div><button class="text-link" data-goto="planning">Ver todos →</button></div><div class="upcoming-list">${upcoming.length ? upcoming.map((item) => `<div class="upcoming-item" data-edit="${escapeHtml(item.id)}"><span class="upcoming-time">${item.date === todayKey() ? item.start || "Hoje" : formatDate(safeDate(item.date), { day: "2-digit", month: "short" })}</span><i class="upcoming-mark"></i><div class="upcoming-copy"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.category)} · ${escapeHtml(item.type || "Atividade")}</small></div></div>`).join("") : `<div class="empty-state"><span class="empty-symbol">✦</span>Nenhum compromisso próximo.<br>Que tal planejar algo bom?</div>`}</div></article></section>`;
  }

  function renderMyDay() {
    const key = dateKey(state.date);
    const events = eventsFor(key);
    const completed = events.filter((a) => a.status === "Realizada").length;
    const actions = `<div class="date-nav"><button class="icon-button" data-shift="-1" aria-label="Dia anterior">‹</button><strong>${formatDate(state.date, { day: "numeric", month: "long", year: "numeric" })}</strong><button class="icon-button" data-shift="1" aria-label="Próximo dia">›</button></div><button class="button button-quiet" data-action="today">Hoje</button>`;
    const rows = events.length ? events.map((item) => `<div class="timeline-row"><div class="timeline-time">${escapeHtml(item.start || "—")}</div><div class="timeline-slot">${activityCard(item)}</div></div>`).join("") : `<div class="empty-state"><span class="empty-symbol">◷</span>Este dia está livre por enquanto.<br>Adicione uma atividade para começar seu planejamento.</div>`;
    return `${pageHeading("ROTINA COM INTENÇÃO", "Meu dia", "Organize seus horários e acompanhe cada conquista.", actions)}<section class="stats-grid"><article class="card stat-card"><div class="stat-top"><span>Planejadas</span><i class="stat-icon">◷</i></div><div class="stat-value">${events.length}</div><div class="stat-caption">Para ${formatDate(state.date, { day: "numeric", month: "long" })}</div></article><article class="card stat-card"><div class="stat-top"><span>Realizadas</span><i class="stat-icon">✓</i></div><div class="stat-value">${completed}</div><div class="stat-caption">${events.length ? Math.round(completed / events.length * 100) : 0}% do dia concluído</div></article><article class="card stat-card"><div class="stat-top"><span>Em andamento</span><i class="stat-icon">◌</i></div><div class="stat-value">${events.filter((a) => a.status === "Em andamento").length}</div><div class="stat-caption">Continue no seu ritmo</div></article><article class="card stat-card"><div class="stat-top"><span>Pendentes</span><i class="stat-icon">⌁</i></div><div class="stat-value">${events.filter((a) => a.status === "Agendada").length}</div><div class="stat-caption">Ainda há tempo para realizar</div></article></section><section class="card section-card"><div class="section-head"><div><div class="section-title">Sua linha do tempo</div><span class="section-subtitle">${WEEKDAYS[state.date.getDay()]} · ${formatDate(state.date, { day: "numeric", month: "long" })}</span></div><button class="button button-quiet" data-action="add-selected">＋ Adicionar</button></div><div class="timeline">${rows}</div></section>`;
  }

  function renderCalendar() {
    const title = state.calendarView === "Ano" ? String(state.date.getFullYear()) : state.calendarView === "Semana" ? `${formatDate(weekStart(state.date), { day: "numeric", month: "short" })} – ${formatDate(weekEnd(state.date), { day: "numeric", month: "short", year: "numeric" })}` : state.calendarView === "Dia" ? formatDate(state.date, { day: "numeric", month: "long", year: "numeric" }) : `${MONTHS[state.date.getMonth()]} ${state.date.getFullYear()}`;
    const actions = `<div class="date-nav"><button class="icon-button" data-shift="-1" aria-label="Período anterior">‹</button><strong>${title}</strong><button class="icon-button" data-shift="1" aria-label="Próximo período">›</button></div><button class="button button-quiet" data-action="today">Hoje</button>`;
    const tabs = `<div class="calendar-toolbar"><div class="view-tabs">${["Dia", "Semana", "Mês", "Ano"].map((view) => `<button class="view-tab ${state.calendarView === view ? "active" : ""}" data-view="${view}">${view}</button>`).join("")}</div></div>`;
    let calendar;
    if (state.calendarView === "Dia") calendar = renderCalendarDay();
    else if (state.calendarView === "Semana") calendar = renderCalendarWeek();
    else if (state.calendarView === "Ano") calendar = renderCalendarYear();
    else calendar = renderCalendarMonth();
    return `${pageHeading("SEU TEMPO EM PERSPECTIVA", "Calendário", "Visualize seus planos e navegue entre suas datas.", actions)}${tabs}<section class="card calendar-card">${calendar}</section>`;
  }

  function weekStart(date) { const result = new Date(date); result.setDate(result.getDate() - ((result.getDay() + 6) % 7)); result.setHours(0, 0, 0, 0); return result; }
  function weekEnd(date) { const result = weekStart(date); result.setDate(result.getDate() + 6); return result; }
  function renderCalendarMonth() {
    const first = new Date(state.date.getFullYear(), state.date.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(first); start.setDate(first.getDate() - offset);
    const days = Array.from({ length: 42 }, (_, index) => { const day = new Date(start); day.setDate(start.getDate() + index); return day; });
    return `<div class="month-grid">${["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d) => `<div class="month-weekday">${d}</div>`).join("")}${days.map((day) => {
      const key = dateKey(day);
      const items = eventsFor(key);
      return `<div class="month-day ${day.getMonth() !== state.date.getMonth() ? "outside" : ""} ${key === todayKey() ? "today" : ""} ${key === dateKey(state.date) ? "selected" : ""}" data-date="${key}"><span class="day-number">${day.getDate()}</span><div class="month-events">${items.slice(0, 2).map((item) => `<div class="month-event ${item.status === "Realizada" ? "green" : item.status === "Em andamento" ? "orange" : ""}" data-edit="${escapeHtml(item.id)}">${escapeHtml(item.start ? `${item.start} ` : "")}${escapeHtml(item.name)}</div>`).join("")}${items.length > 2 ? `<span class="more-events">+${items.length - 2} mais</span>` : ""}</div></div>`;
    }).join("")}</div>`;
  }

  function renderCalendarWeek() {
    const start = weekStart(state.date);
    const days = Array.from({ length: 7 }, (_, i) => { const date = new Date(start); date.setDate(start.getDate() + i); return date; });
    const hours = Array.from({ length: 14 }, (_, i) => i + 7);
    return `<div class="week-grid"><div class="week-grid-head"></div>${days.map((day) => `<div class="week-grid-head ${dateKey(day) === todayKey() ? "today" : ""}">${WEEKDAYS_SHORT[day.getDay()]}<b>${day.getDate()}</b></div>`).join("")}${hours.map((hour) => `<div class="week-hour">${String(hour).padStart(2, "0")}:00</div>${days.map((day) => {
      const items = eventsFor(dateKey(day)).filter((item) => item.start && Number(item.start.slice(0, 2)) === hour);
      return `<div class="week-cell" data-date="${dateKey(day)}" data-hour="${String(hour).padStart(2, "0")}">${items.map((item) => `<div class="week-event" data-edit="${escapeHtml(item.id)}">${escapeHtml(item.start)} ${escapeHtml(item.name)}</div>`).join("")}</div>`;
    }).join("")}`).join("")}</div>`;
  }

  function renderCalendarDay() {
    const items = eventsFor(dateKey(state.date));
    return items.length ? `<div class="timeline">${items.map((item) => `<div class="timeline-row"><div class="timeline-time">${escapeHtml(item.start || "—")}</div><div class="timeline-slot">${activityCard(item)}</div></div>`).join("")}</div>` : `<div class="empty-state"><span class="empty-symbol">▦</span>Nenhuma atividade nesta data.<br>Toque no dia para adicionar um plano.</div>`;
  }

  function renderCalendarYear() {
    return `<div class="year-grid">${Array.from({ length: 12 }, (_, month) => {
      const first = new Date(state.date.getFullYear(), month, 1);
      const offset = (first.getDay() + 6) % 7;
      const daysInMonth = new Date(state.date.getFullYear(), month + 1, 0).getDate();
      const cells = Array.from({ length: offset + daysInMonth }, (_, i) => {
        if (i < offset) return `<span></span>`;
        const day = i - offset + 1;
        const date = new Date(state.date.getFullYear(), month, day);
        const key = dateKey(date);
        return `<span class="${key === todayKey() ? "mini-today" : ""} ${eventsFor(key).length ? "mini-has-event" : ""}" data-date="${key}">${day}</span>`;
      });
      return `<div class="mini-month"><h3>${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)}</h3><div class="mini-days">${["S", "T", "Q", "Q", "S", "S", "D"].map((d) => `<span class="mini-label">${d}</span>`).join("")}${cells.join("")}</div></div>`;
    }).join("")}</div>`;
  }

  function renderPlanning() {
    const types = ["Todos", "Compromisso", "Projeto", "Objetivo", "Acontecimento", "Atividade"];
    const filtered = sortActivities(state.activities.filter((item) => state.planningType === "Todos" || (item.type || "Atividade") === state.planningType));
    const chips = types.map((type) => `<button class="filter-chip ${state.planningType === type ? "active" : ""}" data-planning-type="${type}">${type}</button>`).join("");
    const cards = filtered.length ? filtered.map((item) => {
      const date = safeDate(item.date);
      return `<article class="card planning-card" data-edit="${escapeHtml(item.id)}"><div class="planning-date"><b>${String(date.getDate()).padStart(2, "0")}</b><small>${SHORT_MONTHS[date.getMonth()]}</small></div><div class="planning-details"><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.description || item.notes || "Sem descrição adicional.")}</p></div><div class="planning-meta"><span class="event-category">${escapeHtml(item.type || "Atividade")}</span><span class="badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span><button type="button" class="activity-delete-button" data-delete-activity="${escapeHtml(item.id)}" aria-label="Excluir ${escapeHtml(item.name)}">Excluir</button></div></article>`;
    }).join("") : `<div class="card empty-state"><span class="empty-symbol">✳</span>Nenhum plano por aqui ainda.<br>Comece adicionando uma atividade, projeto ou objetivo.</div>`;
    return `${pageHeading("SEUS PRÓXIMOS CAPÍTULOS", "Planejamento", "Compromissos, projetos e objetivos — tudo no seu tempo.", `<button class="button button-primary" data-action="add-selected">＋ Novo plano</button>`)}<div class="planning-tabs">${chips}</div><div class="planning-list">${cards}</div>`;
  }

  function getHistoryItems() {
    return sortActivities(state.activities.filter((item) => {
      const { from, to, category } = state.historyFilters;
      return (!from || item.date >= from) && (!to || item.date <= to) && (!category || item.category === category);
    }));
  }

  function downloadHistoryReport() {
    const items = getHistoryItems();
    const reportMonths = [...new Set(items.map((item) => item.date.slice(0, 7)))];
    const reportTitle = reportMonths.length === 1
      ? `Relatório do mês de ${MONTHS[safeDate(`${reportMonths[0]}-01`).getMonth()]} de ${reportMonths[0].slice(0, 4)}`
      : "Relatório de atividades";
    const period = items.length
      ? `${formatDate(safeDate(items[0].date), { day: "2-digit", month: "long", year: "numeric" })} a ${formatDate(safeDate(items[items.length - 1].date), { day: "2-digit", month: "long", year: "numeric" })}`
      : "Nenhuma atividade encontrada";
    const rows = items.map((item) => {
      const date = safeDate(item.date);
      const cells = [
        item.name,
        item.description || "—",
        formatDate(date, { day: "2-digit", month: "2-digit", year: "numeric" }),
        item.start || "—",
        item.end || "—",
        item.category || "—",
        item.type || "Atividade",
        item.status || "—",
        item.notes || "—"
      ];
      return `<tr>${cells.map((value) => `<td>${escapeHtml(value)}</td>`).join("")}</tr>`;
    }).join("");
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(reportTitle)}</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px; color: #29263a; background: #f7f6fb; font: 14px Arial, sans-serif; }
    main { max-width: 1200px; margin: 0 auto; padding: 28px; background: #fff; border: 1px solid #e8e4f0; border-radius: 12px; }
    h1 { margin: 0 0 8px; color: #59429a; font-size: 24px; }
    p { margin: 6px 0; color: #686477; }
    .table-wrap { margin-top: 24px; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 10px 8px; border: 1px solid #e8e4f0; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { color: #59429a; background: #f2effa; font-weight: 700; }
    tbody tr:nth-child(even) { background: #faf9fc; }
    @media print { body { padding: 0; background: #fff; } main { max-width: none; padding: 0; border: 0; } }
    @media (max-width: 700px) { body { padding: 12px; } main { padding: 16px; } }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(reportTitle)}</h1>
    <p>Período: ${escapeHtml(period)}</p>
    <p>Relatório gerado em ${escapeHtml(formatDate(new Date(), { day: "2-digit", month: "long", year: "numeric" }))} · ${items.length} atividade${items.length === 1 ? "" : "s"}</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Nome</th><th>Descrição</th><th>Data</th><th>Hora de início</th><th>Hora de término</th><th>Categoria</th><th>Tipo</th><th>Status</th><th>Observações</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9">Nenhuma atividade encontrada para os filtros selecionados.</td></tr>`}</tbody>
      </table>
    </div>
  </main>
</body>
</html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `relatorio-hazuni-${todayKey()}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Relatório em tabela baixado.");
  }

  function renderHistory() {
    const items = getHistoryItems();
    const content = items.length ? `<div class="table-wrap"><table class="history-table"><thead><tr><th>Atividade</th><th>Data</th><th>Horário</th><th>Categoria</th><th>Status</th><th>Ações</th></tr></thead><tbody>${items.map((item) => `<tr data-edit="${escapeHtml(item.id)}"><td>${escapeHtml(item.name)}<br><span class="muted-cell">${escapeHtml(item.type || "Atividade")}</span></td><td>${formatDate(safeDate(item.date), { day: "2-digit", month: "short", year: "numeric" })}</td><td>${escapeHtml(item.start || "—")}${item.end ? ` – ${escapeHtml(item.end)}` : ""}</td><td>${escapeHtml(item.category)}</td><td><span class="badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td><td><button type="button" class="activity-delete-button" data-delete-activity="${escapeHtml(item.id)}" aria-label="Excluir ${escapeHtml(item.name)}">Excluir</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state"><span class="empty-symbol">↺</span>Nenhuma atividade encontrada para este período.</div>`;
    return `${pageHeading("SEU CAMINHO ATÉ AQUI", "Histórico", "Relembre atividades por data, mês, ano e categoria.", `<button class="button button-primary" type="button" data-action="export-history">Baixar relatório</button>`)}<section class="card history-filters"><div class="field"><label for="history-from">De</label><div class="date-picker-wrap"><input id="history-from" class="date-picker-input" type="text" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa" value="${escapeHtml(formatDateForInput(state.historyFilters.from))}" aria-haspopup="dialog" aria-expanded="false"><div class="date-picker hidden"></div></div></div><div class="field"><label for="history-to">Até</label><div class="date-picker-wrap"><input id="history-to" class="date-picker-input" type="text" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa" value="${escapeHtml(formatDateForInput(state.historyFilters.to))}" aria-haspopup="dialog" aria-expanded="false"><div class="date-picker hidden"></div></div></div><div class="field"><label for="history-category">Categoria</label><select id="history-category"><option value="">Todas as categorias</option>${["Trabalho", "Pessoal", "Estudos", "Saúde", "Família", "Lazer", "Finanças", "Outro"].map((c) => `<option ${state.historyFilters.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div><button class="button button-quiet" data-action="clear-history">Limpar filtros</button></section><div class="history-summary">${items.length} atividade${items.length === 1 ? "" : "s"} no seu histórico</div><section class="card section-card">${content}</section>`;
  }

  function render() {
    const labels = { dashboard: "Visão geral", myday: "Meu dia", calendar: "Calendário", planning: "Planejamento", history: "Histórico" };
    $("#breadcrumb-current").textContent = labels[state.page];
    $$(".nav-link[data-page]").forEach((button) => button.classList.toggle("active", button.dataset.page === state.page));
    const renderers = { dashboard: renderDashboard, myday: renderMyDay, calendar: renderCalendar, planning: renderPlanning, history: renderHistory };
    $("#page-content").innerHTML = renderers[state.page]();
    setupDatePickers();
  }

  function openActivity(activity = null, date = null, start = null) {
    const form = $("#activity-form");
    form.reset();
    $("#activity-error").textContent = "";
    $("#activity-id").value = activity?.id || "";
    $("#modal-title").textContent = activity ? "Editar atividade" : "Nova atividade";
    $("#activity-name").value = activity?.name || "";
    $("#activity-description").value = activity?.description || "";
    $("#activity-date").value = formatDateForInput(activity?.date || date || dateKey(state.page === "calendar" || state.page === "myday" ? state.date : new Date()));
    $("#activity-category").value = activity?.category || "Pessoal";
    $("#activity-start").value = activity?.start || start || "09:00";
    $("#activity-end").value = activity?.end || (start ? `${String((Number(start.slice(0, 2)) + 1) % 24).padStart(2, "0")}:00` : "10:00");
    $("#activity-type").value = activity?.type || "Atividade";
    $("#activity-status").value = activity?.status || "Agendada";
    $("#activity-notes").value = activity?.notes || "";
    $("#delete-activity").classList.toggle("hidden", !activity);
    $("#activity-modal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    $("#activity-name").focus();
  }

  function closeActivity() {
    $("#activity-modal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  async function submitActivity(event) {
    event.preventDefault();
    const start = $("#activity-start").value;
    const end = $("#activity-end").value;
    const error = $("#activity-error");
    const activityDate = parseInputDate($("#activity-date").value);
    if (!activityDate) { error.textContent = "Informe uma data válida no formato dd/mm/aaaa."; $("#activity-date").focus(); return; }
    if (start && end && end < start) { error.textContent = "O horário de término deve ser posterior ao início."; return; }
    const id = $("#activity-id").value || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    const existing = state.activities.find((item) => item.id === id);
    const activity = {
      id, userId: state.user.email, name: $("#activity-name").value.trim(),
      description: $("#activity-description").value.trim(), date: activityDate,
      category: $("#activity-category").value, start, end, type: $("#activity-type").value,
      status: $("#activity-status").value, notes: $("#activity-notes").value.trim(),
      createdAt: existing?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    try {
      await saveActivity(activity);
      state.activities = sortActivities([...state.activities.filter((item) => item.id !== id), activity]);
      closeActivity();
      render();
      showToast(existing ? "Atividade atualizada." : "Atividade salva no seu planejamento.");
    } catch (err) {
      error.textContent = err.message || "Não foi possível salvar. Tente novamente.";
    }
  }

  async function deleteActivityById(id) {
    const activity = state.activities.find((item) => item.id === id);
    if (!activity || !window.confirm(`Excluir "${activity.name}"? Esta ação não pode ser desfeita.`)) return;
    const editingThisActivity = !$("#activity-modal").classList.contains("hidden") && $("#activity-id").value === id;
    try {
      await removeActivity(id);
      state.activities = state.activities.filter((item) => item.id !== id);
      if (editingThisActivity) closeActivity();
      render();
      showToast("Atividade excluída.");
    } catch (err) {
      const message = err.message || "Não foi possível excluir esta atividade.";
      if (editingThisActivity) $("#activity-error").textContent = message;
      else showToast(message);
    }
  }

  async function deleteCurrentActivity() {
    await deleteActivityById($("#activity-id").value);
  }

  function navigateDate(amount) {
    if (state.page === "calendar") {
      if (state.calendarView === "Ano" || state.calendarView === "Mês") {
        const year = state.date.getFullYear() + (state.calendarView === "Ano" ? amount : 0);
        const month = state.date.getMonth() + (state.calendarView === "Mês" ? amount : 0);
        const day = state.date.getDate();
        state.date = new Date(year, month, 1);
        state.date.setDate(Math.min(day, new Date(year, month + 1, 0).getDate()));
      }
      else if (state.calendarView === "Semana") state.date.setDate(state.date.getDate() + amount * 7);
      else state.date.setDate(state.date.getDate() + amount);
    } else state.date.setDate(state.date.getDate() + amount);
    render();
  }

  async function toggleTheme() {
    state.user.theme = state.user.theme === "dark" ? "light" : "dark";
    try {
      await saveUser(state.user);
      document.body.classList.toggle("dark", state.user.theme === "dark");
      $("#theme-toggle").querySelector("span:nth-child(2)").textContent = state.user.theme === "dark" ? "Modo claro" : "Modo escuro";
    } catch (err) {
      showToast(err.message || "Não foi possível salvar a aparência.");
    }
  }

  function goToPage(page) {
    if (!["dashboard", "myday", "calendar", "planning", "history"].includes(page)) return;
    state.page = page;
    $("#sidebar").classList.remove("open");
    $("#sidebar-overlay").classList.remove("open");
    render();
  }

  function setupDatePickers() {
    $$(".date-picker-input").forEach((input) => {
      input.setAttribute("lang", "pt-BR");
      input.autocomplete = "off";
    });
  }

  function closeDatePickers(except = null) {
    $$(".date-picker-wrap").forEach((wrap) => {
      if (wrap !== except) {
        $(".date-picker", wrap).classList.add("hidden");
        $(".date-picker-input", wrap).setAttribute("aria-expanded", "false");
      }
    });
  }

  function drawDatePicker(input, monthDate) {
    const wrap = input.closest(".date-picker-wrap");
    const picker = $(".date-picker", wrap);
    const year = monthDate.getFullYear(), month = monthDate.getMonth();
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const selected = parseInputDate(input.value);
    const cells = Array.from({ length: offset }, () => `<span class="date-picker-empty"></span>`);
    for (let day = 1; day <= days; day += 1) {
      const key = dateKey(new Date(year, month, day));
      const classes = [key === todayKey() ? "today" : "", key === selected ? "selected" : ""].filter(Boolean).join(" ");
      cells.push(`<button type="button" class="date-picker-day ${classes}" data-picker-date="${key}">${day}</button>`);
    }
    picker.dataset.year = String(year);
    picker.dataset.month = String(month);
    picker.innerHTML = `<div class="date-picker-header"><button type="button" class="date-picker-nav" data-picker-action="previous" aria-label="Mês anterior">‹</button><strong>${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)} ${year}</strong><button type="button" class="date-picker-nav" data-picker-action="next" aria-label="Próximo mês">›</button></div><div class="date-picker-weekdays">${["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((day) => `<span>${day}</span>`).join("")}</div><div class="date-picker-days">${cells.join("")}</div><div class="date-picker-footer"><button type="button" class="date-picker-today" data-picker-action="today">Hoje</button></div>`;
  }

  function openDatePicker(input) {
    const wrap = input.closest(".date-picker-wrap");
    if (!wrap) return;
    closeDatePickers(wrap);
    const selected = parseInputDate(input.value);
    drawDatePicker(input, selected ? safeDate(selected) : new Date());
    $(".date-picker", wrap).classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
  }

  function selectDate(input, key) {
    input.value = formatDateForInput(key);
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.setAttribute("aria-invalid", "false");
    closeDatePickers();
  }

  function bindEvents() {
    $("#auth-form").addEventListener("submit", handleAuth);
    $("#auth-switch").addEventListener("click", () => setAuthMode(state.authMode === "login" ? "register" : "login"));
    $(".password-toggle").addEventListener("click", () => {
      const input = $("#auth-password");
      input.type = input.type === "password" ? "text" : "password";
    });
    $("#activity-form").addEventListener("submit", submitActivity);
    $("#delete-activity").addEventListener("click", deleteCurrentActivity);
    $$(".modal-close").forEach((button) => button.addEventListener("click", closeActivity));
    $("#activity-modal").addEventListener("click", (event) => { if (event.target === $("#activity-modal")) closeActivity(); });
    $("#quick-add").addEventListener("click", () => openActivity());
    $("#mobile-add").addEventListener("click", () => openActivity());
    $("#theme-toggle").addEventListener("click", toggleTheme);
    $("#logout-button").addEventListener("click", () => {
      localStorage.removeItem("hazuni-session");
      state.user = null;
      state.activities = [];
      state.page = "dashboard";
      state.historyFilters = { from: "", to: "", category: "" };
      state.planningType = "Todos";
      $("#app-shell").classList.add("hidden");
      $("#auth-screen").classList.remove("hidden");
      setAuthMode("login");
    });
    $("#mobile-menu").addEventListener("click", () => { $("#sidebar").classList.add("open"); $("#sidebar-overlay").classList.add("open"); });
    $("#sidebar-overlay").addEventListener("click", () => { $("#sidebar").classList.remove("open"); $("#sidebar-overlay").classList.remove("open"); });
    document.addEventListener("click", (event) => {
      const dateInput = event.target.closest(".date-picker-input");
      if (dateInput) { openDatePicker(dateInput); return; }
      const pickerAction = event.target.closest("[data-picker-action]");
      if (pickerAction) {
        const wrap = pickerAction.closest(".date-picker-wrap");
        const input = $(".date-picker-input", wrap);
        const picker = $(".date-picker", wrap);
        const monthDate = new Date(Number(picker.dataset.year), Number(picker.dataset.month), 1);
        if (pickerAction.dataset.pickerAction === "today") { selectDate(input, todayKey()); return; }
        monthDate.setMonth(monthDate.getMonth() + (pickerAction.dataset.pickerAction === "next" ? 1 : -1));
        drawDatePicker(input, monthDate);
        return;
      }
      const pickerDate = event.target.closest("[data-picker-date]");
      if (pickerDate) {
        const input = $(".date-picker-input", pickerDate.closest(".date-picker-wrap"));
        selectDate(input, pickerDate.dataset.pickerDate);
        return;
      }
      const pageButton = event.target.closest("[data-page], [data-goto]");
      if (pageButton) { goToPage(pageButton.dataset.page || pageButton.dataset.goto); return; }
      const edit = event.target.closest("[data-edit]");
      const deleteButton = event.target.closest("[data-delete-activity]");
      if (deleteButton) { event.stopPropagation(); deleteActivityById(deleteButton.dataset.deleteActivity); return; }
      if (edit) { const activity = state.activities.find((item) => item.id === edit.dataset.edit); if (activity) openActivity(activity); return; }
      const cell = event.target.closest(".week-cell");
      if (cell) { openActivity(null, cell.dataset.date, `${cell.dataset.hour}:00`); return; }
      const dateItem = event.target.closest("[data-date]");
      if (dateItem) { state.date = safeDate(dateItem.dataset.date); if (state.page === "dashboard") goToPage("myday"); else { if (state.page === "calendar" && state.calendarView === "Ano") state.calendarView = "Mês"; render(); } return; }
      const shift = event.target.closest("[data-shift]");
      if (shift) { navigateDate(Number(shift.dataset.shift)); return; }
      const view = event.target.closest("[data-view]");
      if (view) { state.calendarView = view.dataset.view; render(); return; }
      const planningType = event.target.closest("[data-planning-type]");
      if (planningType) { state.planningType = planningType.dataset.planningType; render(); return; }
      const action = event.target.closest("[data-action]");
      if (action) {
        if (action.dataset.action === "add-today") openActivity(null, todayKey());
        if (action.dataset.action === "add-selected") openActivity();
        if (action.dataset.action === "today") { state.date = new Date(); render(); }
        if (action.dataset.action === "clear-history") { state.historyFilters = { from: "", to: "", category: "" }; render(); }
        if (action.dataset.action === "export-history") downloadHistoryReport();
        return;
      }
    });
    document.addEventListener("focusin", (event) => {
      if (event.target.matches(".date-picker-input")) openDatePicker(event.target);
    });
    document.addEventListener("pointerdown", (event) => {
      if (!event.target.closest(".date-picker-wrap")) closeDatePickers();
    });
    document.addEventListener("input", (event) => {
      if (event.target.matches(".date-picker-input")) {
        const valid = !event.target.value || Boolean(parseInputDate(event.target.value));
        event.target.setAttribute("aria-invalid", String(!valid));
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeDatePickers();
    });
    $("#page-content").addEventListener("change", (event) => {
      if (event.target.matches("#history-from, #history-to, #history-category")) {
        state.historyFilters = {
          from: parseInputDate($("#history-from").value),
          to: parseInputDate($("#history-to").value),
          category: $("#history-category").value
        };
        render();
      }
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeActivity(); });
  }

  async function init() {
    $("#auth-year").textContent = new Date().getFullYear();
    try {
      state.db = await openDatabase();
      bindEvents();
      registerServiceWorker();
      const email = localStorage.getItem("hazuni-session");
      if (email) {
        state.user = await getUser(email);
        if (state.user) { await enterApp(); return; }
        localStorage.removeItem("hazuni-session");
      }
      setAuthMode("login");
    } catch (err) {
      $("#auth-error").textContent = err.message || "Seu navegador não conseguiu iniciar o banco de dados local.";
    }
  }

  init();
})();
