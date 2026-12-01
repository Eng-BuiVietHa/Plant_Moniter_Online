import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  update,
  onValue,
  query,
  orderByChild,
  limitToLast,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-database.js";

const firebaseConfigured = Object.values(firebaseConfig).every(
  (value) => value && !value.includes("YOUR_")
);
const isDemoMode = !firebaseConfigured;
const firebaseApp = firebaseConfigured ? initializeApp(firebaseConfig) : null;
const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null;
const firebaseDatabase = firebaseApp ? getDatabase(firebaseApp) : null;

document.addEventListener("DOMContentLoaded", () => {
  const state = {
    mode: "off", // 'auto' | 'manual' | 'off'
    relayOn: false,
    tempThreshold: 30.0,
    humiThreshold: 45.0,
    timer: {
      startHour: 6,
      startMin: 30,
      endHour: 7,
      endMin: 0,
      enabled: true
    },
    soilPump: {
      mode: "off",
      relayOn: false,
      startBelowPct: 50,
      stopAbovePct: 80,
      rawDry: 3000,
      rawWet: 1500,
      timerEnabled: false,
      startTime: "06:30",
      endTime: "07:00"
    },
    logs: []
  };

  // --- Tham chiếu DOM ---
  const dateEl = document.getElementById("current-date");
  const timeEl = document.getElementById("current-time");
  const connBadgeEl = document.getElementById("connection-badge");
  const connTextEl = document.getElementById("connection-text");
  const pumpBadgeEl = document.getElementById("pump-badge");
  const pumpTextEl = document.getElementById("pump-text");
  const climateModeLabelEl = document.getElementById("climate-mode-label");
  const treeMascotEl = document.getElementById("tree-mascot");

  const tempEl = document.getElementById("temp-value");
  const humiEl = document.getElementById("humi-value");
  const soilEl = document.getElementById("soil-value");

  const modeButtons = document.querySelectorAll('.ctrl-btn[data-pump-mode="climate"][data-mode]');
  const soilModeButtons = document.querySelectorAll('.ctrl-btn[data-pump-mode="soil"][data-mode]');
  const btnTimerOpen = document.getElementById("btn-timer");
  const timerBadgeText = document.getElementById("timer-badge-text");

  const timerModal = document.getElementById("timer-modal");
  const btnCloseModal = document.getElementById("btn-close-modal");
  const btnCancelTimer = document.getElementById("btn-cancel-timer");
  const btnSaveTimer = document.getElementById("btn-save-timer");
  const timerEnabledInput = document.getElementById("timer-enabled");
  const climateTempThresholdInput = document.getElementById("climate-temp-threshold");
  const climateHumiThresholdInput = document.getElementById("climate-humi-threshold");
  const timerStartTimeInput = document.getElementById("timer-start-time");
  const timerEndTimeInput = document.getElementById("timer-end-time");
  const timerSettingsError = document.getElementById("timer-settings-error");

  const soilPumpBadgeEl = document.getElementById("soil-pump-badge");
  const soilPumpTextEl = document.getElementById("soil-pump-text");
  const soilModeLabelEl = document.getElementById("soil-mode-label");
  const soilTimerBadgeEl = document.getElementById("soil-timer-badge");
  const btnSoilSettings = document.getElementById("btn-soil-settings");
  const soilSettingsModal = document.getElementById("soil-settings-modal");
  const btnCloseSoilModal = document.getElementById("btn-close-soil-modal");
  const btnCancelSoilSettings = document.getElementById("btn-cancel-soil-settings");
  const btnSaveSoilSettings = document.getElementById("btn-save-soil-settings");
  const soilSettingsError = document.getElementById("soil-settings-error");
  const soilStartBelowInput = document.getElementById("soil-start-below");
  const soilStopAboveInput = document.getElementById("soil-stop-above");
  const soilTimerEnabledInput = document.getElementById("soil-timer-enabled");
  const soilStartTimeInput = document.getElementById("soil-start-time");
  const soilEndTimeInput = document.getElementById("soil-end-time");

  const pad2 = (n) => String(n).padStart(2, "0");

  // ============================================================
  // 2. ĐỒNG HỒ NGÀY & GIỜ REALTIME
  // ============================================================
  function updateLocalClock() {
    const now = new Date();
    dateEl.textContent = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
    timeEl.textContent = `${pad2(now.getHours())} : ${pad2(now.getMinutes())} : ${pad2(now.getSeconds())}`;
  }
  updateLocalClock();
  setInterval(updateLocalClock, 1000);

  // ============================================================
  // 3. CẬP NHẬT TRẠNG THÁI NÚT BẤM & MÁY BƠM
  // ============================================================
  function setConnectionStatus(ok, customLabel) {
    connBadgeEl.classList.toggle("connected", ok);
    connBadgeEl.classList.toggle("disconnected", !ok);
    connTextEl.textContent = customLabel || (ok ? "Đã kết nối" : "Mất kết nối");
  }

  function renderDeviceStateUI() {
    modeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.mode);
    });
    soilModeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.soilPump.mode);
    });

    pumpBadgeEl.classList.toggle("running", state.relayOn);
    pumpTextEl.textContent = state.relayOn ? "Phun sương: Đang chạy" : "Phun sương: Đang tắt";
    climateModeLabelEl.textContent = state.mode === "auto"
      ? "Đang tự động"
      : state.mode === "manual" ? "Bật tay" : "Đang tắt";
    treeMascotEl.classList.toggle("active-breeze", state.relayOn);

    soilPumpBadgeEl.classList.toggle("running", state.soilPump.relayOn);
    soilPumpTextEl.textContent = state.soilPump.relayOn
      ? "Bơm tưới: Đang chạy"
      : "Bơm tưới: Đang tắt";
    soilModeLabelEl.textContent = state.soilPump.mode === "auto"
      ? "Đang tự động"
      : state.soilPump.mode === "manual" ? "Bật tay" : "Đang tắt";

    if (state.timer.enabled) {
      const sStr = `${pad2(state.timer.startHour)}:${pad2(state.timer.startMin)}`;
      const eStr = `${pad2(state.timer.endHour)}:${pad2(state.timer.endMin)}`;
      timerBadgeText.textContent = `${sStr} – ${eStr}`;
      timerBadgeText.classList.remove("hidden");
    } else {
      timerBadgeText.classList.add("hidden");
    }

    if (state.soilPump.timerEnabled) {
      soilTimerBadgeEl.textContent = `${state.soilPump.startTime} – ${state.soilPump.endTime}`;
      soilTimerBadgeEl.classList.remove("hidden");
    } else {
      soilTimerBadgeEl.classList.add("hidden");
    }
  }

  // ============================================================
  // 4. VẼ BIỂU ĐỒ ĐƯỜNG MỀM VỚI DẢI MÀU NHẠT PHÍA DƯỚI
  // ============================================================
  function buildSparklineSVG(values, strokeColor, gradId) {
    if (!values || values.length === 0) return "";
    const width = 320;
    const height = 52;
    const padX = 6;
    const padY = 8;

    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const span = maxVal - minVal || 1;

    const points = values.map((v, idx) => {
      const x = values.length === 1
        ? width / 2
        : padX + (idx / (values.length - 1)) * (width - padX * 2);
      const y = height - padY - ((v - minVal) / span) * (height - padY * 2);
      return { x, y };
    });

    const linePts = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const firstX = points[0].x.toFixed(1);
    const lastX = points[points.length - 1].x.toFixed(1);
    const areaPts = `${firstX},${height} ${linePts} ${lastX},${height}`;

    const circles = points
      .map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="#ffffff" stroke="${strokeColor}" stroke-width="2.2" />`)
      .join("");

    return `
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        <polygon fill="url(#${gradId})" points="${areaPts}" />
        <polyline
          fill="none"
          stroke="${strokeColor}"
          stroke-width="2.3"
          stroke-linecap="round"
          stroke-linejoin="round"
          points="${linePts}"
        />
        ${circles}
      </svg>
    `;
  }

  function renderAnalyticsUI() {
    const logs = state.logs;
    const valuesFor = (field) => logs
      .map((entry) => entry[field])
      .filter((value) => value !== null && value !== undefined && Number.isFinite(Number(value)))
      .map(Number);
    const temps = valuesFor("temperature");
    const humis = valuesFor("humidity");
    const soils = valuesFor("soil_moisture_pct");
    const latest = logs[logs.length - 1] || {};
    const latestSoil = [...logs].reverse().find((entry) =>
      entry.soil_moisture_pct !== null && entry.soil_moisture_pct !== undefined &&
      Number.isFinite(Number(entry.soil_moisture_pct))
    );

    tempEl.textContent = latest.temperature !== null && latest.temperature !== undefined && Number.isFinite(Number(latest.temperature))
      ? Number(latest.temperature).toFixed(1) : "--";
    humiEl.textContent = latest.humidity !== null && latest.humidity !== undefined && Number.isFinite(Number(latest.humidity))
      ? Number(latest.humidity).toFixed(1) : "--";
    soilEl.textContent = latestSoil ? Number(latestSoil.soil_moisture_pct).toFixed(0) : "--";
    const average = (values) => values.length
      ? (values.reduce((total, value) => total + value, 0) / values.length).toFixed(1)
      : "--";
    document.getElementById("avg-temp").textContent = `${average(temps)}°C`;
    document.getElementById("avg-humi").textContent = `${average(humis)}%`;
    document.getElementById("avg-soil").textContent = soils.length
      ? `${average(soils)}%`
      : "--%";
    const renderRange = (values, minId, maxId, suffix, decimals = 1) => {
      document.getElementById(minId).textContent = values.length
        ? `${Math.min(...values).toFixed(decimals)}${suffix}` : `--${suffix}`;
      document.getElementById(maxId).textContent = values.length
        ? `${Math.max(...values).toFixed(decimals)}${suffix}` : `--${suffix}`;
    };
    renderRange(temps, "temp-min-label", "temp-max-label", "°");
    renderRange(humis, "humi-min-label", "humi-max-label", "%");
    renderRange(soils, "soil-min-label", "soil-max-label", "%", 0);

    const renderChart = (id, values, color, gradient) => {
      document.getElementById(id).innerHTML = values.length
        ? buildSparklineSVG(values, color, gradient)
        : "<span class=\"chart-empty\">Chưa có dữ liệu</span>";
    };
    renderChart("temp-sparkline", temps, "#16a34a", "grad-temp");
    renderChart("humi-sparkline", humis, "#0ea5e9", "grad-humi");
    renderChart("soil-sparkline", soils, "#84cc16", "grad-soil");

    const firstLog = logs.find((entry) => entry.created_at);
    const lastLog = [...logs].reverse().find((entry) => entry.created_at);
    if (firstLog) {
      const firstDate = new Date(firstLog.created_at);
      document.getElementById("oldest-time-label").textContent =
        `${pad2(firstDate.getHours())}:${pad2(firstDate.getMinutes())}`;
    }
    if (lastLog) {
      const lastDate = new Date(lastLog.created_at);
      document.getElementById("newest-time-label").textContent =
        `${pad2(lastDate.getHours())}:${pad2(lastDate.getMinutes())}`;
    }
  }

  // ============================================================
  // 5. CÀI ĐẶT PHUN SƯƠNG
  // ============================================================
  function renderTimerInputs() {
    climateTempThresholdInput.value = state.tempThreshold;
    climateHumiThresholdInput.value = state.humiThreshold;
    timerStartTimeInput.value = `${pad2(state.timer.startHour)}:${pad2(state.timer.startMin)}`;
    timerEndTimeInput.value = `${pad2(state.timer.endHour)}:${pad2(state.timer.endMin)}`;
    timerEnabledInput.checked = state.timer.enabled;
    timerSettingsError.textContent = "";
    timerSettingsError.classList.add("hidden");
  }

  [climateTempThresholdInput, climateHumiThresholdInput, timerStartTimeInput, timerEndTimeInput].forEach((input) => {
    input.addEventListener("input", () => {
      timerSettingsError.textContent = "";
      timerSettingsError.classList.add("hidden");
    });
  });

  btnTimerOpen.addEventListener("click", () => {
    renderTimerInputs();
    timerModal.classList.remove("hidden");
  });

  const closeModal = () => timerModal.classList.add("hidden");
  btnCloseModal.addEventListener("click", closeModal);
  btnCancelTimer.addEventListener("click", closeModal);
  timerModal.addEventListener("click", (e) => {
    if (e.target === timerModal) closeModal();
  });

  function syncSoilThresholdBounds(changedField = "") {
    let startBelow = soilStartBelowInput.valueAsNumber;
    let stopAbove = soilStopAboveInput.valueAsNumber;

    if (changedField === "start" && Number.isFinite(startBelow)) {
      startBelow = Math.max(0, Math.min(99, Math.trunc(startBelow)));
      soilStartBelowInput.value = String(startBelow);
      if (Number.isFinite(stopAbove) && stopAbove <= startBelow) {
        stopAbove = Math.min(100, startBelow + 1);
        soilStopAboveInput.value = String(stopAbove);
      }
    } else if (changedField === "stop" && Number.isFinite(stopAbove)) {
      stopAbove = Math.max(1, Math.min(100, Math.trunc(stopAbove)));
      soilStopAboveInput.value = String(stopAbove);
      if (Number.isFinite(startBelow) && startBelow >= stopAbove) {
        startBelow = Math.max(0, stopAbove - 1);
        soilStartBelowInput.value = String(startBelow);
      }
    }

    startBelow = soilStartBelowInput.valueAsNumber;
    stopAbove = soilStopAboveInput.valueAsNumber;
    soilStartBelowInput.min = "0";
    soilStartBelowInput.max = Number.isFinite(stopAbove)
      ? String(Math.max(0, stopAbove - 1))
      : "99";
    soilStopAboveInput.min = Number.isFinite(startBelow)
      ? String(Math.min(100, startBelow + 1))
      : "1";
    soilStopAboveInput.max = "100";
  }

  soilStartBelowInput.addEventListener("input", () => {
    syncSoilThresholdBounds("start");
    soilSettingsError.classList.add("hidden");
  });
  soilStopAboveInput.addEventListener("input", () => {
    syncSoilThresholdBounds("stop");
    soilSettingsError.classList.add("hidden");
  });

  function renderSoilSettingsInputs() {
    soilStartBelowInput.value = state.soilPump.startBelowPct;
    soilStopAboveInput.value = state.soilPump.stopAbovePct;
    syncSoilThresholdBounds();
    soilTimerEnabledInput.checked = state.soilPump.timerEnabled;
    soilStartTimeInput.value = state.soilPump.startTime;
    soilEndTimeInput.value = state.soilPump.endTime;
    soilSettingsError.classList.add("hidden");
  }

  btnSoilSettings.addEventListener("click", () => {
    renderSoilSettingsInputs();
    soilSettingsModal.classList.remove("hidden");
  });

  const closeSoilSettings = () => soilSettingsModal.classList.add("hidden");
  btnCloseSoilModal.addEventListener("click", closeSoilSettings);
  btnCancelSoilSettings.addEventListener("click", closeSoilSettings);
  soilSettingsModal.addEventListener("click", (event) => {
    if (event.target === soilSettingsModal) closeSoilSettings();
  });

  btnSaveSoilSettings.addEventListener("click", async () => {
    const startBelowPct = soilStartBelowInput.valueAsNumber;
    const stopAbovePct = soilStopAboveInput.valueAsNumber;
    const startTime = soilStartTimeInput.value;
    const endTime = soilEndTimeInput.value;
    if (!Number.isInteger(startBelowPct) || !Number.isInteger(stopAbovePct) ||
        startBelowPct < 0 || startBelowPct > 99 || stopAbovePct < 1 ||
        stopAbovePct > 100 || startBelowPct >= stopAbovePct) {
      soilSettingsError.textContent = "Ngưỡng bật phải thấp hơn ngưỡng tắt.";
      soilSettingsError.classList.remove("hidden");
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) {
      soilSettingsError.textContent = "Hãy chọn giờ bắt đầu và kết thúc hợp lệ.";
      soilSettingsError.classList.remove("hidden");
      return;
    }

    state.soilPump.startBelowPct = startBelowPct;
    state.soilPump.stopAbovePct = stopAbovePct;
    state.soilPump.timerEnabled = soilTimerEnabledInput.checked;
    state.soilPump.startTime = startTime;
    state.soilPump.endTime = endTime;
    closeSoilSettings();
    renderDeviceStateUI();
    await updateDeviceStateOnCloud({
      soil_start_below_pct: startBelowPct,
      soil_stop_above_pct: stopAbovePct,
      soil_timer_enabled: state.soilPump.timerEnabled,
      soil_start_time: startTime,
      soil_end_time: endTime
    });
  });

  // ============================================================
  // 6. GỬI LỆNH LÊN FIREBASE
  // ============================================================
  async function updateDeviceStateOnCloud(patch) {
    if (isDemoMode) {
      if (patch.mode !== undefined) {
        state.mode = patch.mode;
        state.relayOn = patch.mode === "manual";
      }
      if (patch.soil_pump_mode !== undefined) {
        state.soilPump.mode = patch.soil_pump_mode;
        if (patch.soil_pump_mode === "manual") state.soilPump.relayOn = true;
        if (patch.soil_pump_mode === "off") state.soilPump.relayOn = false;
      }
      renderDeviceStateUI();
      return;
    }

    try {
      await update(ref(firebaseDatabase, "device_state"), {
        ...patch,
        updated_at: serverTimestamp()
      });
    } catch (error) {
      console.error("Lỗi cập nhật Firebase:", error);
      setConnectionStatus(false, "Lỗi đồng bộ Firebase");
    }
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const selectedMode = btn.dataset.mode;
      state.mode = selectedMode;
      renderDeviceStateUI();
      await updateDeviceStateOnCloud({ mode: selectedMode });
    });
  });

  soilModeButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const selectedMode = btn.dataset.mode;
      state.soilPump.mode = selectedMode;
      if (selectedMode === "manual") state.soilPump.relayOn = true;
      if (selectedMode === "off") state.soilPump.relayOn = false;
      renderDeviceStateUI();
      await updateDeviceStateOnCloud({ soil_pump_mode: selectedMode });
    });
  });

  btnSaveTimer.addEventListener("click", async () => {
    const tempThreshold = climateTempThresholdInput.valueAsNumber;
    const humiThreshold = climateHumiThresholdInput.valueAsNumber;
    const startStr = timerStartTimeInput.value;
    const endStr = timerEndTimeInput.value;
    const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

    if (!Number.isFinite(tempThreshold) || tempThreshold < 0 || tempThreshold > 50 ||
        !Number.isFinite(humiThreshold) || humiThreshold < 0 || humiThreshold > 100) {
      timerSettingsError.textContent = "Nhiệt độ cần từ 0 đến 50°C, độ ẩm không khí từ 0 đến 100%.";
      timerSettingsError.classList.remove("hidden");
      return;
    }

    if (!timePattern.test(startStr) || !timePattern.test(endStr)) {
      timerSettingsError.textContent = "Hãy chọn giờ bắt đầu và giờ kết thúc.";
      timerSettingsError.classList.remove("hidden");
      return;
    }

    state.tempThreshold = tempThreshold;
    state.humiThreshold = humiThreshold;
    [state.timer.startHour, state.timer.startMin] = startStr.split(":").map(Number);
    [state.timer.endHour, state.timer.endMin] = endStr.split(":").map(Number);
    state.timer.enabled = timerEnabledInput.checked;
    closeModal();
    renderDeviceStateUI();

    await updateDeviceStateOnCloud({
      temp_threshold: tempThreshold,
      humi_threshold: humiThreshold,
      timer_enabled: state.timer.enabled,
      start_time: startStr,
      end_time: endStr
    });
  });

  // ============================================================
  // 7. ĐỒNG BỘ DỮ LIỆU REALTIME TỪ FIREBASE
  // ============================================================
  function applyRemoteStateRow(row) {
    if (!row) return;
    state.mode = row.mode || "off";
    state.relayOn = Boolean(row.relay_on);
    state.soilPump.mode = row.soil_pump_mode || "off";
    state.soilPump.relayOn = Boolean(row.soil_relay_on);
    if (row.temp_threshold !== undefined) state.tempThreshold = Number(row.temp_threshold);
    if (row.humi_threshold !== undefined) state.humiThreshold = Number(row.humi_threshold);
    if (row.soil_start_below_pct !== undefined) state.soilPump.startBelowPct = Number(row.soil_start_below_pct);
    if (row.soil_stop_above_pct !== undefined) state.soilPump.stopAbovePct = Number(row.soil_stop_above_pct);
    if (row.soil_raw_dry !== undefined) state.soilPump.rawDry = Number(row.soil_raw_dry);
    if (row.soil_raw_wet !== undefined) state.soilPump.rawWet = Number(row.soil_raw_wet);
    state.soilPump.timerEnabled = Boolean(row.soil_timer_enabled);
    if (row.soil_start_time) state.soilPump.startTime = row.soil_start_time;
    if (row.soil_end_time) state.soilPump.endTime = row.soil_end_time;
    state.timer.enabled = Boolean(row.timer_enabled);

    if (row.start_time && row.start_time.includes(":")) {
      const [sh, sm] = row.start_time.split(":").map(Number);
      state.timer.startHour = sh;
      state.timer.startMin = sm;
    }
    if (row.end_time && row.end_time.includes(":")) {
      const [eh, em] = row.end_time.split(":").map(Number);
      state.timer.endHour = eh;
      state.timer.endMin = em;
    }

    renderDeviceStateUI();
  }

  async function initCloudSync() {
    if (isDemoMode) {
      setConnectionStatus(true, "Bản xem thử · chưa cấu hình Firebase");
      state.logs = [
        { temperature: 29.8, humidity: 72.8, soil_moisture_pct: 51, soil_raw: 1980 },
        { temperature: 30.0, humidity: 73.5, soil_moisture_pct: 49, soil_raw: 2010 },
        { temperature: 30.1, humidity: 73.0, soil_moisture_pct: 47, soil_raw: 2040 },
        { temperature: 30.1, humidity: 72.3, soil_moisture_pct: 45, soil_raw: 2070 },
        { temperature: 30.3, humidity: 72.3, soil_moisture_pct: 43, soil_raw: 2100 },
        { temperature: 30.3, humidity: 71.7, soil_moisture_pct: 41, soil_raw: 2130 },
        { temperature: 30.5, humidity: 71.2, soil_moisture_pct: 39, soil_raw: 2160 },
        { temperature: 30.6, humidity: 70.4, soil_moisture_pct: 37, soil_raw: 2190 },
        { temperature: 30.8, humidity: 70.1, soil_moisture_pct: 35, soil_raw: 2220 },
        { temperature: 30.9, humidity: 69.9, soil_moisture_pct: 33, soil_raw: 2250 }
      ];
      renderDeviceStateUI();
      renderAnalyticsUI();
      return;
    }

    try {
      await signInAnonymously(firebaseAuth);
      const stateRef = ref(firebaseDatabase, "device_state");
      const defaultState = {
        mode: "off",
        relay_on: false,
        soil_pump_mode: "off",
        soil_relay_on: false,
        temp_threshold: 30,
        humi_threshold: 45,
        soil_start_below_pct: 50,
        soil_stop_above_pct: 80,
        soil_raw_dry: 3000,
        soil_raw_wet: 1500,
        soil_timer_enabled: false,
        soil_start_time: "06:30",
        soil_end_time: "07:00",
        control_config_version: 4,
        timer_enabled: false,
        start_time: "06:30",
        end_time: "07:00"
      };

      await runTransaction(stateRef, (current) => {
        const existing = current && typeof current === "object" ? current : {};
        const next = { ...defaultState, ...existing };
        const currentConfigVersion = Number(existing.control_config_version || 0);

        // Migrate the previous default threshold once; preserve later user edits.
        if (currentConfigVersion < 2 && Number(existing.humi_threshold) === 60) {
          next.humi_threshold = 45;
        }
        if (currentConfigVersion < 4 &&
            Number(existing.soil_start_below_pct) === 30 &&
            Number(existing.soil_stop_above_pct) === 45) {
          next.soil_start_below_pct = 50;
          next.soil_stop_above_pct = 80;
        }
        next.control_config_version = 4;
        return next;
      }, { applyLocally: false });

      onValue(stateRef, (snapshot) => {
        const row = snapshot.val();
        if (row) {
          applyRemoteStateRow(row);
          setConnectionStatus(true, "Đã kết nối Firebase");
        }
      }, (error) => {
        console.error("Lỗi đọc device_state từ Firebase:", error);
        setConnectionStatus(false, "Lỗi đọc Firebase");
      });

      const logsQuery = query(
        ref(firebaseDatabase, "sensor_logs"),
        orderByChild("created_at"),
        limitToLast(10)
      );
      onValue(logsQuery, (snapshot) => {
        const logs = [];
        snapshot.forEach((child) => {
          logs.push({ id: child.key, ...child.val() });
        });
        logs.sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
        state.logs = logs;
        renderAnalyticsUI();
        setConnectionStatus(true, "Đã kết nối Firebase");
      }, (error) => {
        console.error("Lỗi đọc sensor_logs từ Firebase:", error);
        setConnectionStatus(false, "Lỗi đọc Firebase");
      });
    } catch (error) {
      console.error("Không thể khởi tạo Firebase:", error);
      setConnectionStatus(false, "Lỗi kết nối Firebase");
    }
  }

  initCloudSync();
  if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Lỗi đăng ký Service Worker:", err);
    });
  });
}
});
