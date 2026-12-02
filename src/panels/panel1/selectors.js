// ============================================================
// Panel 1 Selectors — cms.redfoxx.me
// Confirmed via live portal inspection (2026-10-03)
// ============================================================
module.exports = {
  login: {
    username: '#username',              // Confirmed: id="username"
    password: '#password',              // Confirmed: id="password"
    submitButton: 'button[type="submit"]',
    errorMessage: '[role="alert"]',
  },

  dashboard: {
    urlPattern: '/dashboard',
    sidebar: '[aria-label="Sidebar Navigation"]',
    createLine: 'a[href*="create-line"]',
    manageLines: 'a[href*="manage-lines"]',
  },

  createLine: {
    // URL: /en/dashboard/create-line
    pageUrl: 'https://cms.redfoxx.me/en/dashboard/create-line',
    // Username field (auto-generates if left blank; use Generate button)
    usernameInput: 'input[name="username"]',  // id="_r_g_-form-item", name="username"
    generateButton: 'button:has-text("Generate")',
    // Subscription: <select> with <option> values — use value directly
    subscriptionSelect: 'select',            // role="combobox" wrapping a <select>
    subscriptionCombobox: '[role="combobox"]', // Radix UI combobox for subscription

    // Trial plan option values (confirmed from HTML)
    trialPlans: {
      '24h': '1637',  // FOX TRIAL 24 HOUR
      '12h': '1636',  // FOX TRIAL 12 HOUR
      '6h':  '1635',  // FOX TRIAL 6 HOUR
      '3h':  '1634',  // FOX TRIAL 3 HOUR
      '1h':  '1633',  // FOX TRIAL 1 HOUR
    },

    // Confirm / Add / Cancel buttons
    confirmButton: 'button:has-text("Confirm")',
    addButton: 'button:has-text("Add")',
    cancelButton: 'button:has-text("Cancel")',

    // After creation — credential extraction
    // The page will show a result dialog/panel with the new credentials
    resultUsername: '[data-username], td:has-text("Username") ~ td, .credential-username',
    resultPassword: '[data-password], td:has-text("Password") ~ td, .credential-password',
    resultM3U: 'a[href*="get.php"], [data-m3u]',
  },

  manageLines: {
    // URL: /en/dashboard/manage-lines
    pageUrl: 'https://cms.redfoxx.me/en/dashboard/manage-lines',
    // Search box confirmed: placeholder="Username or ID..."
    searchInput: 'input[placeholder="Username or ID..."]',
    // Quick MAG / Quick M3U — buttons confirmed on this page
    quickMagButton: 'button:has-text("Quick MAG")',
    quickM3UButton: 'button:has-text("Quick M3U")',
    // Switch account — confirmed: aria-label="Switch account"
    switchAccountButton: 'button[aria-label="Switch account"]',
    // Row actions
    openMenuButton: 'button:has-text("Open menu")',
    tableRows: 'table tbody tr',
    // Pagination
    nextPageButton: 'button[aria-label="Next page"]',
    prevPageButton: 'button[aria-label="Previous page"]',
  },
};
