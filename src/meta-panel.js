// Game information panel (left side): fills the player, result, date, time control, event
// and round fields from the root PGN metadata. The markup and the field ids live in index.html.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A PGN tag value is usable unless it is empty or a placeholder ("?", "*", "-").
export function metaValue(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && !/^[?*-]+$/.test(text) ? text : null;
}

// PGN date (YYYY.MM.DD, with ?? for unknown parts) to a readable form, e.g. "1 Oct 2026".
export function formatMetaDate(value) {
  const match = /^(\d{4}|\?{4})\.(\d{2}|\?{2})\.(\d{2}|\?{2})$/.exec(value || '');
  if (!match) return metaValue(value);
  const [, year, month, day] = match;
  const hasYear = /^\d{4}$/.test(year);
  const hasMonth = /^\d{2}$/.test(month) && Number(month) >= 1 && Number(month) <= 12;
  const hasDay = /^\d{2}$/.test(day) && Number(day) >= 1;
  if (hasYear && hasMonth && hasDay) return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
  if (hasYear && hasMonth) return `${MONTHS[Number(month) - 1]} ${year}`;
  if (hasYear) return year;
  return null;
}

// Rating in brackets, or null when the tag is missing or not a number.
export function metaElo(value) {
  const text = metaValue(value);
  return text && /^\d+$/.test(text) ? `(${text})` : null;
}

// PGN TimeControl ("300+3") to a readable form ("5+3"). Whole minutes are shown
// in minutes, other base times in seconds ("90s+1"). Values that do not match the
// clock format are shown as they are, e.g. "1/86400".
export function formatTimeControl(value) {
  const text = metaValue(value);
  if (!text) return null;
  const match = /^(\d+)(?:\+(\d+))?$/.exec(text);
  if (!match) return text;
  const [, base, increment] = match;
  const seconds = Number(base);
  const baseText = seconds > 0 && seconds % 60 === 0 ? `${seconds / 60}` : `${seconds}s`;
  return increment === undefined ? baseText : `${baseText}+${increment}`;
}

// elements: { panel }. getMetadata() returns the root PGN metadata object.
// The panel is hidden when there is nothing to show. Fields without a value are hidden.
export function createMetaPanel({ elements = {}, getMetadata }) {
  const { panel } = elements;

  function render() {
    if (!panel) return;
    const meta = getMetadata?.() || {};
    const white = metaValue(meta.White);
    const black = metaValue(meta.Black);
    const fields = {
      'meta-white-name': white,
      'meta-white-elo': metaElo(meta.WhiteElo),
      'meta-black-name': black,
      'meta-black-elo': metaElo(meta.BlackElo),
      'meta-result': metaValue(meta.Result),
      'meta-date': formatMetaDate(meta.Date),
      'meta-time': formatTimeControl(meta.TimeControl) ? `Time control: ${formatTimeControl(meta.TimeControl)}` : null,
      'meta-event': metaValue(meta.Event),
      'meta-round': metaValue(meta.Round) ? `Round ${metaValue(meta.Round)}` : null,
    };
    for (const [id, text] of Object.entries(fields)) {
      const node = document.getElementById(id);
      node.textContent = text ?? '';
      node.hidden = !text;
    }
    // A player row is shown only when the player's name is known.
    document.getElementById('meta-white').hidden = !white;
    document.getElementById('meta-black').hidden = !black;
    const hasData = Object.values(fields).some(Boolean);
    panel.hidden = !hasData;
  }

  return { render };
}
