/**
 * Meeting & Call Auto-Summary Helper
 * Uses Gemini API when GEMINI_API_KEY is configured, with a deterministic
 * extractive summary fallback when running without an AI key.
 */
async function summarizeTranscript(transcript) {
  const clean = (transcript || '').trim();
  if (!clean) return 'No transcript provided.';

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [{
                text: `Summarize this IPTV customer call or meeting transcript in 3-5 concise bullet points (include customer intent, device/panel discussed, outcome, and any follow-up action):\n\n${clean.slice(0, 12000)}`
              }]
            }]
          })
        }
      );
      const data = await res.json();
      const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (aiText) return aiText;
    } catch {
      // Fall back to extractive summary
    }
  }

  // Deterministic extractive fallback
  const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length <= 3) return lines.join(' ');
  const keyLines = [lines[0], lines[Math.floor(lines.length / 2)], lines[lines.length - 1]];
  return `Auto-summary (${lines.length} turns): ${keyLines.join(' | ').slice(0, 500)}`;
}

module.exports = { summarizeTranscript };
