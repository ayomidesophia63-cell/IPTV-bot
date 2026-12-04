-- Multi-Tenant SaaS Schema for IPTV Automation

CREATE TABLE IF NOT EXISTS tenants (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(64) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  panel_type VARCHAR(32) NOT NULL CHECK (panel_type IN ('redfoxx', 'python', 'amigo8k')),
  panel_url TEXT NOT NULL,
  panel_username VARCHAR(120) NOT NULL,
  panel_password VARCHAR(255) NOT NULL,
  stream_host VARCHAR(255) DEFAULT '',
  trial_plan_id VARCHAR(64) DEFAULT '',
  whatsapp_phone_number_id VARCHAR(64) UNIQUE,
  meta_access_token TEXT,
  default_lang VARCHAR(8) DEFAULT 'fr',
  cooldown_hours INTEGER DEFAULT 24,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trials_log (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  customer_phone VARCHAR(64),
  channel VARCHAR(32) NOT NULL DEFAULT 'api',
  panel_type VARCHAR(32) NOT NULL,
  username VARCHAR(120),
  password VARCHAR(120),
  m3u_link TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'success',
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenants_phone_id ON tenants(whatsapp_phone_number_id);
CREATE INDEX IF NOT EXISTS idx_trials_tenant_phone ON trials_log(tenant_id, customer_phone, created_at DESC);
