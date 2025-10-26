// ===== DOM =====
const apiBaseInp = document.getElementById('apiBase');
const apiKeyInp  = document.getElementById('apiKey');
const saveBtn    = document.getElementById('saveCfg');
const devSel     = document.getElementById('deviceSelect');
const rangeSel   = document.getElementById('rangeSelect');
const downSel    = document.getElementById('downSelect');
const refreshBtn = document.getElementById('refreshBtn');
const autoChk    = document.getElementById('autoRefresh');

const nowDiv     = document.getElementById('nowValues');
const statsDiv   = document.getElementById('stats');
const nowDevice  = document.getElementById('nowDevice');
const nowTime    = document.getElementById('nowTime');
const nowTemp    = document.getElementById('nowTemp');
const nowHum     = document.getElementById('nowHum');

// ===== LOCAL STORAGE KEYS =====
const LS = {
  apiBase: 'dht_api_base',
  apiKey: 'dht_api_key',
  deviceId: 'dht_device',
  minutes: 'dht_minutes',
  down: 'dht_down',
  auto: 'dht_auto',
};

function loadCfg() {
  apiBaseInp.value = localStorage.getItem(LS.apiBase) || 'http://192.168.1.20:3000';
  apiKeyInp.value  = localStorage.getItem(LS.apiKey)  || 'supersecretkey123';
  rangeSel.value   = localStorage.getItem(LS.minutes) || '1440';
  downSel.value    = localStorage.getItem(LS.down)    || '2';
  autoChk.checked  = (localStorage.getItem(LS.auto) ?? 'true') === 'true';
}
function saveCfg() {
  localStorage.setItem(LS.apiBase, apiBaseInp.value.trim());
  localStorage.setItem(LS.apiKey, apiKeyInp.value.trim());
  localStorage.setItem(LS.minutes, rangeSel.value);
  localStorage.setItem(LS.down, downSel.value);
  localStorage.setItem(LS.auto, autoChk.checked ? 'true' : 'false');
}
saveBtn.addEventListener('click', () => { saveCfg(); boot(); });

// ===== FETCH HELPERS =====
async function apiGet(path) {
  const base = apiBaseInp.value.trim().replace(/\/+$/, '');
  const url = `${base}${path}`;
  const res = await fetch(url, { headers: { 'X-API-KEY': apiKeyInp.value.trim() } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

// ===== CHARTS (dark theme tuned) =====
let tempChart, humChart;

function makeLineGradient(canvas, colorHex, alpha = 0.18) {
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, hexToRgba(colorHex, alpha));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  return g;
}

function hexToRgba(hex, a) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  return `rgba(${r},${g},${b},${a})`;
}

function makeChart(canvas, label, unit, color, gridColor = 'rgba(200,220,255,0.08)') {
  const fill = makeLineGradient(canvas, color, 0.22);

  return new Chart(canvas, {
    type: 'line',
    data: {
      labels: [],
      datasets: [{
        label: `${label} (${unit})`,
        data: [],
        borderColor: color,
        backgroundColor: fill,
        fill: true,
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 2,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          ticks: { color: '#b8c7e0', maxRotation: 0, autoSkip: true },
          grid: { color: gridColor }
        },
        y: {
          ticks: { color: '#b8c7e0' },
          grid: { color: gridColor }
        }
      },
      plugins: {
        legend: {
          labels: { color: '#e7ecf2', boxWidth: 10 }
        },
        tooltip: {
          callbacks: {
            label: ctx => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(2)} ${unit}`
          }
        }
      }
    }
  });
}

// ===== DEVICES =====
async function loadDevices() {
  const ids = await apiGet('/api/devices');
  devSel.innerHTML = '';
  for (const id of ids) {
    const opt = document.createElement('option');
    opt.value = id; opt.textContent = id;
    devSel.appendChild(opt);
  }
  const saved = localStorage.getItem(LS.deviceId);
  if (saved && ids.includes(saved)) devSel.value = saved;
  else if (ids.length) devSel.value = ids[0];

  devSel.addEventListener('change', () => {
    localStorage.setItem(LS.deviceId, devSel.value);
    refresh();
  });
}

// ===== UTIL =====
function fmtLocal(iso) {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2,'0');
  const mm = String(d.getMinutes()).padStart(2,'0');
  const dd = String(d.getDate()).padStart(2,'0');
  const mo = String(d.getMonth()+1).padStart(2,'0');
  return `${hh}:${mm} ${dd}/${mo}`;
}

// ===== REFRESH =====
async function refresh() {
  saveCfg();
  const dev  = devSel.value || '';
  const mins = rangeSel.value;
  const down = downSel.value;
  const q = new URLSearchParams({ deviceId: dev, minutes: mins, downsample: down });
  const data = await apiGet(`/api/dht/series?${q.toString()}`);

  const labels = data.labels.map(fmtLocal);
  const temps  = data.temperature;
  const hums   = data.humidity;

  // update charts
  tempChart.data.labels = labels;
  tempChart.data.datasets[0].data = temps;
  tempChart.update('none');

  humChart.data.labels = labels;
  humChart.data.datasets[0].data = hums;
  humChart.update('none');

  // hero stats + detail
  const n = labels.length;
  if (n > 0) {
    const lastT = temps[n-1], lastH = hums[n-1];
    nowDevice.textContent = data.deviceId || dev;
    nowTime.textContent   = fmtLocal(data.labels[n-1]);
    nowTemp.textContent   = `${lastT.toFixed(2)} °C`;
    nowHum.textContent    = `${lastH.toFixed(2)} %`;

    nowDiv.innerHTML = `
      <div><b>Thiết bị:</b> ${data.deviceId || dev}</div>
      <div><b>Thời điểm:</b> ${fmtLocal(data.labels[n-1])}</div>
      <div><b>Nhiệt độ:</b> ${lastT.toFixed(2)} °C</div>
      <div><b>Độ ẩm:</b> ${lastH.toFixed(2)} %</div>
    `;

    const minT = Math.min(...temps), maxT = Math.max(...temps);
    const minH = Math.min(...hums),  maxH = Math.max(...hums);
    const avg = arr => arr.reduce((a,b)=>a+b,0)/arr.length;

    statsDiv.innerHTML = `
      <div><b>Khoảng:</b> ${fmtLocal(data.from)} → ${fmtLocal(data.to)}</div>
      <div><b>T (min / avg / max):</b> ${minT.toFixed(2)} / ${avg(temps).toFixed(2)} / ${maxT.toFixed(2)} °C</div>
      <div><b>H (min / avg / max):</b> ${minH.toFixed(2)} / ${avg(hums).toFixed(2)} / ${maxH.toFixed(2)} %</div>
      <div><b>Số điểm:</b> ${n}</div>
    `;
  } else {
    nowDevice.textContent = '—';
    nowTime.textContent   = '—';
    nowTemp.textContent   = '—';
    nowHum.textContent    = '—';
    nowDiv.textContent    = 'Chưa có dữ liệu trong khoảng thời gian đã chọn.';
    statsDiv.textContent  = '';
  }
}

// ===== BOOTSTRAP =====
function boot() {
  // init charts once
  if (!tempChart) {
    tempChart = makeChart(
      document.getElementById('tempChart'),
      'Nhiệt độ', '°C', '#ffb86b'
    );
  }
  if (!humChart) {
    humChart = makeChart(
      document.getElementById('humChart'),
      'Độ ẩm', '%', '#7ad0ff'
    );
  }
  loadDevices().then(refresh).catch(err => console.error(err));
}

loadCfg();
rangeSel.addEventListener('change', refresh);
downSel.addEventListener('change', refresh);
refreshBtn.addEventListener('click', refresh);

let timer = null;
function setAuto() {
  if (timer) { clearInterval(timer); timer = null; }
  if (autoChk.checked) timer = setInterval(refresh, 10000);
}
autoChk.addEventListener('change', () => { saveCfg(); setAuto(); });

window.addEventListener('load', () => {
  boot();
  setAuto();
});
