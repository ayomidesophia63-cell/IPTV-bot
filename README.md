# IPTV Multi-Tenant SaaS Automation (WhatsApp + Retell AI + Admin Dashboard)

White-label, multi-tenant IPTV trial & customer automation platform supporting **Redfoxx**, **Python**, and **Amigo8k** reseller panels, **Meta WhatsApp Cloud API**, **Retell.AI Voice**, **PostgreSQL**, and an **Admin Dashboard** (`/admin`).

## Features
- **3 IPTV Panel Drivers (`src/panels/`):** `CmsPanelDriver` (`redfoxx`, `amigo8k`) and `PythonPanelDriver` (`python`) behind a unified `PanelFactory`.
- **Smart Bilingual WhatsApp Bot (`/webhook`):** French-first with automatic English switching, TV/device onboarding prompt, Python default with automatic failover to Redfoxx/Amigo8k, and duplicate/cooldown protection.
- **Retell.AI Voice Integration (`/api/create-trial` & `/api/retell-webhook`):** Real-time trial creation during live calls plus automatic recording & summary logging.
- **Multi-Tenant PostgreSQL (`src/db/`):** `tenants`, `trials_log`, `bot_settings`, and `call_reports` tables.
- **Admin Dashboard (`/admin`):** Manage tenants/resellers, search live customer accounts across panels, listen to call recordings, auto-summarize meeting transcripts, and edit bot messages.

## Quick Deploy (Docker / Render / Railway)
1. Copy `.env.example` to `.env` (or set the variables in Render/Railway **Environment**).
2. Deploy using the included `Dockerfile`.
3. Open `https://your-domain.com/admin` to manage tenants, view reports, and customize bot prompts.
4. Point Meta WhatsApp Webhook to `https://your-domain.com/webhook` and Retell Custom Tool to `https://your-domain.com/api/create-trial`.
