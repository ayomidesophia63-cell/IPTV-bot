function renderAdminDashboardHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>IPTV SaaS — Admin Dashboard</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; padding: 20px; }
    .wrap { max-width: 980px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; flex-wrap: wrap; gap: 10px; }
    h1 { margin: 0; font-size: 22px; color: #f8fafc; }
    .tabs { display: flex; gap: 8px; margin-bottom: 18px; flex-wrap: wrap; }
    .tab { background: #1e293b; color: #94a3b8; border: 1px solid #334155; padding: 10px 16px; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 13px; }
    .tab.active { background: #22c55e; color: #052e16; border-color: #22c55e; }
    .panel { display: none; background: #1e293b; border-radius: 12px; padding: 20px; margin-bottom: 18px; border: 1px solid #334155; }
    .panel.active { display: block; }
    h2 { margin-top: 0; font-size: 17px; color: #f8fafc; }
    label { display: block; font-size: 12px; color: #94a3b8; margin: 10px 0 4px; }
    input, textarea, select { width: 100%; background: #0f172a; color: #f8fafc; border: 1px solid #334155; border-radius: 8px; padding: 9px 11px; font-size: 13px; }
    textarea { min-height: 75px; resize: vertical; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    button.primary { margin-top: 14px; background: #22c55e; color: #052e16; font-weight: 700; border: none; padding: 10px 18px; border-radius: 8px; cursor: pointer; font-size: 13px; }
    button.primary:hover { background: #16a34a; }
    .status { margin-top: 10px; font-size: 13px; color: #4ade80; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
    th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #334155; vertical-align: top; }
    th { color: #94a3b8; font-weight: 600; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #0f172a; border: 1px solid #334155; }
    .report-card { background: #0f172a; border: 1px solid #334155; border-radius: 10px; padding: 14px; margin-top: 12px; }
    audio { width: 100%; margin-top: 8px; height: 34px; }
    pre { white-space: pre-wrap; font-family: inherit; font-size: 12px; color: #cbd5e1; margin: 6px 0 0; }
  </style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <h1>🎛️ IPTV SaaS — Admin Dashboard</h1>
    <span class="badge" id="dbBadge">Loading...</span>
  </div>

  <div class="tabs">
    <button class="tab active" onclick="showTab('tenants', this)">🏢 Tenants & Panels</button>
    <button class="tab" onclick="showTab('lookup', this)">🔍 Customer Lookup & Trials</button>
    <button class="tab" onclick="showTab('reports', this)">🎙️ Call & Meeting Reports</button>
    <button class="tab" onclick="showTab('settings', this)">⚙️ Bot Settings</button>
  </div>

  <!-- TAB 1: TENANTS -->
  <div id="tab-tenants" class="panel active">
    <h2>Active Reseller Tenants</h2>
    <table><thead><tr><th>Slug</th><th>Name</th><th>Panel</th><th>URL</th><th>WhatsApp Phone ID</th></tr></thead><tbody id="tenantsBody"></tbody></table>

    <h2 style="margin-top:22px;">➕ Add / Update Client Tenant</h2>
    <div class="grid2">
      <div><label>Slug (unique ID)</label><input id="t_slug" placeholder="client-acme" /></div>
      <div><label>Client Name</label><input id="t_name" placeholder="Acme IPTV" /></div>
      <div><label>Panel Type</label><select id="t_type"><option value="python">python</option><option value="redfoxx">redfoxx</option><option value="amigo8k">amigo8k</option></select></div>
      <div><label>Panel URL</label><input id="t_url" placeholder="https://..." /></div>
      <div><label>Panel Username</label><input id="t_user" /></div>
      <div><label>Panel Password</label><input id="t_pass" type="password" /></div>
      <div><label>Stream Host (optional)</label><input id="t_host" placeholder="http://..." /></div>
      <div><label>WhatsApp Phone Number ID (optional)</label><input id="t_wa" placeholder="1303..." /></div>
    </div>
    <button class="primary" onclick="saveTenant()">Save Tenant</button>
    <div id="tenantStatus" class="status"></div>
  </div>

  <!-- TAB 2: CUSTOMER LOOKUP & TRIALS -->
  <div id="tab-lookup" class="panel">
    <h2>🔍 Live Customer Lookup (Across Panels)</h2>
    <div class="grid2">
      <div><label>Panel / Tenant</label><select id="s_tenant"></select></div>
      <div><label>Customer Username</label><input id="s_user" placeholder="e.g. pyx8pc09n" /></div>
    </div>
    <button class="primary" onclick="searchCustomer()">Search Live Panel</button>
    <div id="searchResult" class="report-card" style="display:none;"></div>

    <h2 style="margin-top:22px;">📋 Recent Trials Log</h2>
    <table><thead><tr><th>Time</th><th>Customer</th><th>Channel</th><th>Panel</th><th>Username</th><th>Status</th></tr></thead><tbody id="trialsBody"></tbody></table>
  </div>

  <!-- TAB 3: CALL & MEETING REPORTS -->
  <div id="tab-reports" class="panel">
    <h2>🎙️ Call Recordings & Auto-Summary Reports</h2>
    <p style="font-size:12px;color:#94a3b8;margin-top:0;">Retell webhook URL: <code>/api/retell-webhook</code> (automatically saves recordings & transcripts).</p>
    <div class="grid2">
      <div><label>Meeting / Caller Label</label><input id="r_caller" placeholder="Ley Hima / Client Call" /></div>
      <div><label>Recording URL (optional)</label><input id="r_rec" placeholder="https://..." /></div>
    </div>
    <label>Paste Meeting / Call Transcript (auto-summarized on save):</label>
    <textarea id="r_transcript" placeholder="Paste call or meeting notes/transcript here..."></textarea>
    <button class="primary" onclick="saveReport()">Generate Auto-Summary & Save Report</button>
    <div id="reportStatus" class="status"></div>
    <div id="reportsList"></div>
  </div>

  <!-- TAB 4: BOT SETTINGS -->
  <div id="tab-settings" class="panel">
    <h2>⚙️ Bot Script & Panel Order</h2>
    <label>Default Panel Priority (first = default, next = automatic fallback):</label>
    <select id="primaryPanel">
      <option value="leyma-python,leyma-redfoxx,leyma-amigo8k">Python → Redfoxx → Amigo8k (Recommended)</option>
      <option value="leyma-redfoxx,leyma-python,leyma-amigo8k">Redfoxx → Python → Amigo8k</option>
      <option value="leyma-amigo8k,leyma-python,leyma-redfoxx">Amigo8k → Python → Redfoxx</option>
    </select>
    <label>Custom French Greeting (blank = built-in):</label>
    <textarea id="greeting_fr" placeholder="👋 Bonjour ! ..."></textarea>
    <label>Custom English Greeting (blank = built-in):</label>
    <textarea id="greeting_en" placeholder="👋 Hello! ..."></textarea>
    <label>Custom French "Ask TV/Device" Prompt (blank = built-in):</label>
    <textarea id="ask_device_fr" placeholder="📺 Sur quel appareil / TV ..."></textarea>
    <label>Custom English "Ask TV/Device" Prompt (blank = built-in):</label>
    <textarea id="ask_device_en" placeholder="📺 Which TV or device ..."></textarea>
    <button class="primary" onclick="saveSettings()">Save Settings</button>
    <div id="settingsStatus" class="status"></div>
  </div>
</div>

<script>
  const key = new URLSearchParams(location.search).get('key') || '';
  const qs = key ? '?key=' + encodeURIComponent(key) : '';
  const headers = key ? { 'Content-Type': 'application/json', 'x-admin-key': key } : { 'Content-Type': 'application/json' };

  function showTab(name, btn) {
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.getElementById('tab-' + name).classList.add('active');
    btn.classList.add('active');
  }

  async function loadAll() {
    const h = await fetch('/').then(r => r.json());
    document.getElementById('dbBadge').textContent = 'DB: ' + h.database + ' | Tenants: ' + h.activeTenants;

    const tn = await fetch('/api/admin/tenants' + qs).then(r => r.json());
    const tenants = tn.tenants || [];
    document.getElementById('tenantsBody').innerHTML = tenants.map(t =>
      '<tr><td><code>' + t.slug + '</code></td><td>' + t.name + '</td><td>' + t.panel_type + '</td><td>' + t.panel_url + '</td><td>' + (t.whatsapp_phone_number_id || '-') + '</td></tr>'
    ).join('');
    document.getElementById('s_tenant').innerHTML = tenants.map(t =>
      '<option value="' + t.slug + '">' + t.name + ' (' + t.panel_type + ')</option>'
    ).join('');

    const tr = await fetch('/api/admin/trials' + qs).then(r => r.json());
    document.getElementById('trialsBody').innerHTML = (tr.trials || []).slice(0, 30).map(x =>
      '<tr><td>' + new Date(x.created_at).toLocaleString() + '</td><td>' + (x.customer_phone || '-') + '</td><td>' + (x.channel || '-') + '</td><td>' + x.panel_type + '</td><td><code>' + (x.username || '-') + '</code></td><td>' + x.status + '</td></tr>'
    ).join('');

    const rp = await fetch('/api/admin/reports' + qs).then(r => r.json());
    document.getElementById('reportsList').innerHTML = (rp.reports || []).map(r =>
      '<div class="report-card">' +
        '<div><strong>' + (r.caller_phone || r.call_id) + '</strong> <span class="badge">' + r.source + '</span> <span style="color:#94a3b8;font-size:12px;">' + new Date(r.created_at).toLocaleString() + (r.duration_seconds ? ' • ' + r.duration_seconds + 's' : '') + '</span></div>' +
        (r.recording_url ? '<audio controls src="' + r.recording_url + '"></audio>' : '') +
        '<div style="margin-top:8px;font-size:12px;color:#4ade80;font-weight:600;">Summary:</div><pre>' + (r.summary || 'No summary') + '</pre>' +
        (r.transcript ? '<details style="margin-top:8px;"><summary style="cursor:pointer;font-size:12px;color:#94a3b8;">Full Transcript</summary><pre>' + r.transcript + '</pre></details>' : '') +
      '</div>'
    ).join('');

    const s = await fetch('/api/admin/settings' + qs).then(r => r.json());
    if (s.settings) {
      const orderStr = (s.settings.default_panel_order || []).join(',');
      const sel = document.getElementById('primaryPanel');
      if ([...sel.options].some(o => o.value === orderStr)) sel.value = orderStr;
      document.getElementById('greeting_fr').value = s.settings.greeting_fr || '';
      document.getElementById('greeting_en').value = s.settings.greeting_en || '';
      document.getElementById('ask_device_fr').value = s.settings.ask_device_fr || '';
      document.getElementById('ask_device_en').value = s.settings.ask_device_en || '';
    }
  }

  async function saveTenant() {
    const res = await fetch('/api/admin/tenants' + qs, {
      method: 'POST', headers,
      body: JSON.stringify({
        slug: document.getElementById('t_slug').value.trim(),
        name: document.getElementById('t_name').value.trim(),
        panel_type: document.getElementById('t_type').value,
        panel_url: document.getElementById('t_url').value.trim(),
        panel_username: document.getElementById('t_user').value.trim(),
        panel_password: document.getElementById('t_pass').value,
        stream_host: document.getElementById('t_host').value.trim(),
        whatsapp_phone_number_id: document.getElementById('t_wa').value.trim() || null,
      })
    }).then(r => r.json());
    document.getElementById('tenantStatus').textContent = res.success ? '✅ Tenant saved!' : ('❌ ' + res.error);
    if (res.success) loadAll();
  }

  async function searchCustomer() {
    const box = document.getElementById('searchResult');
    box.style.display = 'block';
    box.textContent = '⏳ Searching live panel...';
    const res = await fetch('/api/admin/search-customer' + qs, {
      method: 'POST', headers,
      body: JSON.stringify({
        tenant_slug: document.getElementById('s_tenant').value,
        username: document.getElementById('s_user').value.trim(),
      })
    }).then(r => r.json());
    box.innerHTML = res.success
      ? '<strong>✅ Found:</strong><pre>' + JSON.stringify(res.data, null, 2) + '</pre>'
      : ('<span style="color:#f87171;">❌ ' + res.error + '</span>');
  }

  async function saveReport() {
    document.getElementById('reportStatus').textContent = '⏳ Summarizing & saving...';
    const res = await fetch('/api/admin/reports' + qs, {
      method: 'POST', headers,
      body: JSON.stringify({
        source: 'meeting',
        caller_phone: document.getElementById('r_caller').value.trim(),
        recording_url: document.getElementById('r_rec').value.trim(),
        transcript: document.getElementById('r_transcript').value,
      })
    }).then(r => r.json());
    document.getElementById('reportStatus').textContent = res.success ? '✅ Report saved & summarized!' : ('❌ ' + res.error);
    if (res.success) {
      document.getElementById('r_transcript').value = '';
      loadAll();
    }
  }

  async function saveSettings() {
    const res = await fetch('/api/admin/settings' + qs, {
      method: 'POST', headers,
      body: JSON.stringify({
        default_panel_order: document.getElementById('primaryPanel').value.split(','),
        greeting_fr: document.getElementById('greeting_fr').value,
        greeting_en: document.getElementById('greeting_en').value,
        ask_device_fr: document.getElementById('ask_device_fr').value,
        ask_device_en: document.getElementById('ask_device_en').value,
      })
    }).then(r => r.json());
    document.getElementById('settingsStatus').textContent = res.success ? '✅ Settings saved!' : ('❌ ' + res.error);
  }

  loadAll();
</script>
</body>
</html>`;
}

module.exports = { renderAdminDashboardHtml };
