// ===== CẤU HÌNH LƯU LOCALSTORAGE =====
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
  const base = apiBaseInp.value.trim().replace(/\/+$/,'');
  const url = `${base}${path}`;
  const res = await fetch(url, { headers: { 'X-API-KEY': apiKeyInp.value.trim() }});
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

// ===== CHARTS =====
let tempChart, humChart;
function makeChart(ctx, label, unit) {
  return new Chart(ctx, {
    type: 'line',
    data: { labels: [], datasets: [{ label: `${label} (${unit})`, data: [], tension: 0.25, pointRadius: 0 }] },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { ticks: { maxRotation: 0, autoSkip: true } },
        y: { beginAtZero: false }
      },
      plugins: { legend: { display: true } }
    }
  });
}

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

function fmtLocal(iso) {
  // ISO → “HH:mm DD/MM”
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2,'0');
  const mm = String(d.getMinutes()).padStart(2,'0');
  const dd = String(d.getDate()).padStart(2,'0');
  const mo = String(d.getMonth()+1).padStart(2,'0');
  return `${hh}:${mm} ${dd}/${mo}`;
}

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

  // cập nhật chart
  tempChart.data.labels = labels;
  tempChart.data.datasets[0].data = temps;
  tempChart.update();

  humChart.data.labels = labels;
  humChart.data.datasets[0].data = hums;
  humChart.update();

  // hiển thị hiện tại & thống kê
  const n = labels.length;
  if (n > 0) {
    const lastT = temps[n-1], lastH = hums[n-1];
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
    nowDiv.textContent = 'Chưa có dữ liệu trong khoảng thời gian đã chọn.';
    statsDiv.textContent = '';
  }
}

// ===== BOOTSTRAP =====
function boot() {
  // khởi tạo chart nếu chưa có
  if (!tempChart) tempChart = makeChart(document.getElementById('tempChart'), 'Nhiệt độ', '°C');
  if (!humChart)  humChart  = makeChart(document.getElementById('humChart'), 'Độ ẩm', '%');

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
