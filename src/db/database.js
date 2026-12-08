const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const logger = require('../utils/logger');

const LOCAL_DB_PATH = path.resolve(__dirname, '../../data/tenants.json');

/**
 * Multi-Tenant Database Layer
 * - Uses PostgreSQL when DATABASE_URL is configured (Render Postgres / Supabase).
 * - Automatically falls back to local JSON store (data/tenants.json) when DATABASE_URL is absent.
 */
class Database {
  constructor() {
    this.pool = null;
    this.usePostgres = Boolean(process.env.DATABASE_URL);
    this.localState = { tenants: [], trials: [], settings: null, reports: [] };
  }

  async init() {
    if (this.usePostgres) {
      this.pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
      });
      const schemaSql = fs.readFileSync(path.resolve(__dirname, 'schema.sql'), 'utf8');
      await this.pool.query(schemaSql);
      logger.info('✅ Connected to PostgreSQL and verified multi-tenant schema.');
    } else {
      const dir = path.dirname(LOCAL_DB_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(LOCAL_DB_PATH)) {
        this.localState = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
      }
      logger.info('📁 DATABASE_URL not set — using local JSON multi-tenant store (data/tenants.json).');
    }

    await this._seedDefaultsIfEmpty();
  }

  _saveLocal() {
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(this.localState, null, 2));
  }

  async _seedDefaultsIfEmpty() {
    const existing = await this.listTenants();
    if (existing.length > 0) return;

    // Seed primary Redfoxx tenant from .env if present
    if (process.env.PORTAL_USERNAME && process.env.PORTAL_PASSWORD) {
      await this.upsertTenant({
        slug: 'leyma-redfoxx',
        name: 'Leyma Redfoxx (Primary)',
        panel_type: 'redfoxx',
        panel_url: 'https://cms.redfoxx.me',
        panel_username: process.env.PORTAL_USERNAME,
        panel_password: process.env.PORTAL_PASSWORD,
        stream_host: process.env.PORTAL_STREAM_HOST || 'http://redfoxx.us',
        trial_plan_id: '1637',
        whatsapp_phone_number_id: process.env.META_PHONE_NUMBER_ID || null,
        meta_access_token: process.env.META_ACCESS_TOKEN || null,
        default_lang: 'fr',
        cooldown_hours: 24,
      });
    }

    // Seed Panel 2 (Python) if configured via env
    if (process.env.PYTHON_PANEL_USERNAME && process.env.PYTHON_PANEL_PASSWORD) {
      await this.upsertTenant({
        slug: 'leyma-python',
        name: 'Leyma Python',
        panel_type: 'python',
        panel_url: process.env.PYTHON_PANEL_URL || 'https://prnvq-xitz13p5ku.crazyupso.com',
        panel_username: process.env.PYTHON_PANEL_USERNAME,
        panel_password: process.env.PYTHON_PANEL_PASSWORD,
        stream_host: process.env.PYTHON_STREAM_HOST || 'http://leymatv.xyz',
        trial_plan_id: '996',
        whatsapp_phone_number_id: process.env.PYTHON_META_PHONE_NUMBER_ID || null,
        meta_access_token: process.env.PYTHON_META_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || null,
        default_lang: 'fr',
        cooldown_hours: 24,
      });
    }

    // Seed Panel 3 (Amigo8k) if configured via env
    if (process.env.AMIGO_PANEL_USERNAME && process.env.AMIGO_PANEL_PASSWORD) {
      await this.upsertTenant({
        slug: 'leyma-amigo8k',
        name: 'Leyma Amigo8k',
        panel_type: 'amigo8k',
        panel_url: process.env.AMIGO_PANEL_URL || 'https://cms.amigo8k.org',
        panel_username: process.env.AMIGO_PANEL_USERNAME,
        panel_password: process.env.AMIGO_PANEL_PASSWORD,
        stream_host: process.env.AMIGO_STREAM_HOST || '',
        trial_plan_id: '1624',
        whatsapp_phone_number_id: process.env.AMIGO_META_PHONE_NUMBER_ID || null,
        meta_access_token: process.env.AMIGO_META_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || null,
        default_lang: 'fr',
        cooldown_hours: 24,
      });
    }
  }

  async listTenants() {
    if (this.usePostgres) {
      const { rows } = await this.pool.query('SELECT * FROM tenants ORDER BY id ASC');
      return rows;
    }
    return this.localState.tenants;
  }

  async getTenantByPhoneId(phoneNumberId) {
    if (!phoneNumberId) return null;
    if (this.usePostgres) {
      const { rows } = await this.pool.query(
        'SELECT * FROM tenants WHERE whatsapp_phone_number_id = $1 AND is_active = TRUE LIMIT 1',
        [phoneNumberId]
      );
      return rows[0] || null;
    }
    return this.localState.tenants.find(t => t.whatsapp_phone_number_id === phoneNumberId && t.is_active !== false) || null;
  }

  async getTenantBySlug(slug) {
    if (!slug) return null;
    if (this.usePostgres) {
      const { rows } = await this.pool.query(
        'SELECT * FROM tenants WHERE slug = $1 AND is_active = TRUE LIMIT 1',
        [slug]
      );
      return rows[0] || null;
    }
    return this.localState.tenants.find(t => t.slug === slug && t.is_active !== false) || null;
  }

  async getDefaultTenant() {
    const all = await this.listTenants();
    return all.find(t => t.is_active !== false) || null;
  }

  async upsertTenant(tenant) {
    if (this.usePostgres) {
      const { rows } = await this.pool.query(
        `INSERT INTO tenants (
          slug, name, panel_type, panel_url, panel_username, panel_password,
          stream_host, trial_plan_id, whatsapp_phone_number_id, meta_access_token,
          default_lang, cooldown_hours, is_active
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        ON CONFLICT (slug) DO UPDATE SET
          name = EXCLUDED.name,
          panel_type = EXCLUDED.panel_type,
          panel_url = EXCLUDED.panel_url,
          panel_username = EXCLUDED.panel_username,
          panel_password = EXCLUDED.panel_password,
          stream_host = EXCLUDED.stream_host,
          trial_plan_id = EXCLUDED.trial_plan_id,
          whatsapp_phone_number_id = EXCLUDED.whatsapp_phone_number_id,
          meta_access_token = EXCLUDED.meta_access_token,
          default_lang = EXCLUDED.default_lang,
          cooldown_hours = EXCLUDED.cooldown_hours,
          is_active = EXCLUDED.is_active,
          updated_at = NOW()
        RETURNING *`,
        [
          tenant.slug,
          tenant.name,
          tenant.panel_type,
          tenant.panel_url,
          tenant.panel_username,
          tenant.panel_password,
          tenant.stream_host || '',
          tenant.trial_plan_id || '',
          tenant.whatsapp_phone_number_id || null,
          tenant.meta_access_token || null,
          tenant.default_lang || 'fr',
          tenant.cooldown_hours ?? 24,
          tenant.is_active !== false,
        ]
      );
      return rows[0];
    }

    const idx = this.localState.tenants.findIndex(t => t.slug === tenant.slug);
    const record = {
      id: idx >= 0 ? this.localState.tenants[idx].id : this.localState.tenants.length + 1,
      ...tenant,
      is_active: tenant.is_active !== false,
      created_at: idx >= 0 ? this.localState.tenants[idx].created_at : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) this.localState.tenants[idx] = record;
    else this.localState.tenants.push(record);
    this._saveLocal();
    return record;
  }

  async logTrial(entry) {
    if (this.usePostgres) {
      const { rows } = await this.pool.query(
        `INSERT INTO trials_log (
          tenant_id, customer_phone, channel, panel_type, username, password, m3u_link, status, error_message
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          entry.tenant_id || null,
          entry.customer_phone || null,
          entry.channel || 'api',
          entry.panel_type,
          entry.username || null,
          entry.password || null,
          entry.m3u_link || null,
          entry.status || 'success',
          entry.error_message || null,
        ]
      );
      return rows[0];
    }

    const record = {
      id: this.localState.trials.length + 1,
      ...entry,
      created_at: new Date().toISOString(),
    };
    this.localState.trials.push(record);
    this._saveLocal();
    return record;
  }

  async listRecentTrials(limit = 50) {
    if (this.usePostgres) {
      const { rows } = await this.pool.query(
        'SELECT * FROM trials_log ORDER BY created_at DESC LIMIT $1',
        [limit]
      );
      return rows;
    }
    return this.localState.trials.slice(-limit).reverse();
  }

  _defaultSettings() {
    return {
      default_panel_order: ['leyma-python', 'leyma-redfoxx', 'leyma-amigo8k'],
      greeting_fr: '',
      greeting_en: '',
      ask_device_fr: '',
      ask_device_en: '',
    };
  }

  async getSettings() {
    const defaults = this._defaultSettings();
    if (this.usePostgres) {
      const { rows } = await this.pool.query('SELECT * FROM bot_settings WHERE id = 1 LIMIT 1');
      if (rows[0]) return { ...defaults, ...rows[0] };
      await this.pool.query(
        'INSERT INTO bot_settings (id, default_panel_order) VALUES (1, $1) ON CONFLICT (id) DO NOTHING',
        [JSON.stringify(defaults.default_panel_order)]
      );
      return defaults;
    }
    return { ...defaults, ...(this.localState.settings || {}) };
  }

  async updateSettings(patch) {
    const current = await this.getSettings();
    const merged = {
      default_panel_order: Array.isArray(patch.default_panel_order) && patch.default_panel_order.length > 0
        ? patch.default_panel_order
        : current.default_panel_order,
      greeting_fr: patch.greeting_fr ?? current.greeting_fr,
      greeting_en: patch.greeting_en ?? current.greeting_en,
      ask_device_fr: patch.ask_device_fr ?? current.ask_device_fr,
      ask_device_en: patch.ask_device_en ?? current.ask_device_en,
    };

    if (this.usePostgres) {
      await this.pool.query(
        `INSERT INTO bot_settings (id, default_panel_order, greeting_fr, greeting_en, ask_device_fr, ask_device_en, updated_at)
         VALUES (1, $1, $2, $3, $4, $5, NOW())
         ON CONFLICT (id) DO UPDATE SET
           default_panel_order = EXCLUDED.default_panel_order,
           greeting_fr = EXCLUDED.greeting_fr,
           greeting_en = EXCLUDED.greeting_en,
           ask_device_fr = EXCLUDED.ask_device_fr,
           ask_device_en = EXCLUDED.ask_device_en,
           updated_at = NOW()`,
        [
          JSON.stringify(merged.default_panel_order),
          merged.greeting_fr,
          merged.greeting_en,
          merged.ask_device_fr,
          merged.ask_device_en,
        ]
      );
      return merged;
    }

    this.localState.settings = merged;
    this._saveLocal();
    return merged;
  }

  async saveCallReport(report) {
    const clean = {
      call_id: report.call_id || `manual-${Date.now()}`,
      source: report.source || 'retell',
      caller_phone: report.caller_phone || '',
      duration_seconds: Number(report.duration_seconds) || 0,
      recording_url: report.recording_url || '',
      transcript: report.transcript || '',
      summary: report.summary || '',
      sentiment: report.sentiment || '',
    };

    if (this.usePostgres) {
      const { rows } = await this.pool.query(
        `INSERT INTO call_reports (call_id, source, caller_phone, duration_seconds, recording_url, transcript, summary, sentiment)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (call_id) DO UPDATE SET
           duration_seconds = COALESCE(NULLIF(EXCLUDED.duration_seconds, 0), call_reports.duration_seconds),
           recording_url = COALESCE(NULLIF(EXCLUDED.recording_url, ''), call_reports.recording_url),
           transcript = COALESCE(NULLIF(EXCLUDED.transcript, ''), call_reports.transcript),
           summary = COALESCE(NULLIF(EXCLUDED.summary, ''), call_reports.summary),
           sentiment = COALESCE(NULLIF(EXCLUDED.sentiment, ''), call_reports.sentiment)
         RETURNING *`,
        [
          clean.call_id, clean.source, clean.caller_phone, clean.duration_seconds,
          clean.recording_url, clean.transcript, clean.summary, clean.sentiment,
        ]
      );
      return rows[0];
    }

    if (!Array.isArray(this.localState.reports)) this.localState.reports = [];
    const idx = this.localState.reports.findIndex(r => r.call_id === clean.call_id);
    const record = {
      id: idx >= 0 ? this.localState.reports[idx].id : this.localState.reports.length + 1,
      ...clean,
      created_at: idx >= 0 ? this.localState.reports[idx].created_at : new Date().toISOString(),
    };
    if (idx >= 0) this.localState.reports[idx] = record;
    else this.localState.reports.push(record);
    this._saveLocal();
    return record;
  }

  async listCallReports(limit = 50) {
    if (this.usePostgres) {
      const { rows } = await this.pool.query('SELECT * FROM call_reports ORDER BY created_at DESC LIMIT $1', [limit]);
      return rows;
    }
    return (this.localState.reports || []).slice(-limit).reverse();
  }
}

module.exports = new Database();
