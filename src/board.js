// Board helpers around chessground: coordinate labels, the player strips (captured pieces,
// material difference, castling rights and clocks), and the arrow tails that chessground's SVG lines do not draw.
// Elements and the clock lookup are passed in, so the pure helpers can be tested without a DOM.
import { formatClockDisplay } from './pgn.js';
import { valueOfCounts, materialOf } from './material.js';
import { castlingRightsOf, piecesOf, positionFromFen } from './rules.js';
import { attachTip } from './eval/tooltip.js';

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
export const CAPTURE_ORDER = ['q', 'r', 'b', 'n', 'p'];

// Chessground's default colors, with slimmer lines (its default lineWidth is 10).
export const SHAPE_BRUSHES = {
  green: { key: 'g', color: '#15781B', opacity: 1, lineWidth: 7 },
  red: { key: 'r', color: '#882020', opacity: 1, lineWidth: 7 },
  blue: { key: 'b', color: '#003088', opacity: 1, lineWidth: 7 },
  yellow: { key: 'y', color: '#e68f00', opacity: 1, lineWidth: 7 },
  // Engine lines. Best line is black, the rest grey.
  black: { key: 'bk', color: '#000000', opacity: 1, lineWidth: 7 },
  grey: { key: 'gy', color: '#5f6570', opacity: 1, lineWidth: 7 },
};

// Maps each brush color to its name. The name picks the theme.css colors for light and dark pages.
export const ARROW_BRUSH_NAMES = {
  '#15781B': 'green',
  '#882020': 'red',
  '#003088': 'blue',
  '#e68f00': 'yellow',
  '#000000': 'black',
  '#5f6570': 'grey',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

// Engine lines are drawn as grey arrows, with the same brush as drawn arrows.
// No per-shape width: a custom width would rename the arrowhead marker and lose its styling.
export function engineArrowShapes(lines) {
  return lines.slice(0, 6).flatMap((line, index) => {
    const uci = line.pv[0];
    if (!uci) return [];
    return [
      {
        orig: uci.slice(0, 2),
        dest: uci.slice(2, 4),
        brush: index === 0 ? 'black' : 'grey',
      },
    ];
  });
}

const START_COUNTS = { q: 1, r: 2, b: 2, n: 2, p: 8 };

// Per capturing side, the opponent pieces it has captured, as { type: count }.
// Every opponent piece missing from the board counts, not just the material
// difference. The position alone cannot tell promotions from captures, so each
// extra non-pawn piece on a side is taken to be a promoted pawn, and that pawn
// is not counted as captured. A promoted piece that was later captured is
// counted as a missing piece of its promoted type's starting count, or not at all.
// Keys are the capturing colour.
export function capturedOf(fen) {
  const pos = positionFromFen(fen);
  const { counts } = materialOf(pos ? piecesOf(pos) : []);
  const captured = { w: {}, b: {} };
  for (const side of ['w', 'b']) {
    const opponent = side === 'w' ? 'b' : 'w';
    let promoted = 0;
    for (const type of ['q', 'r', 'b', 'n']) {
      const missing = START_COUNTS[type] - counts[opponent][type];
      if (missing > 0) captured[side][type] = missing;
      else promoted += -missing;
    }
    const pawnsMissing = START_COUNTS.p - counts[opponent].p - promoted;
    if (pawnsMissing > 0) captured[side].p = pawnsMissing;
  }
  return captured;
}

function span(text) {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

// elements: { board, coordsFilesTop, coordsRanksLeft, coordsRanksRight, coordsFilesBottom,
//             arrowTailDefs, stripTop, stripBottom, main } (any may be null, except board).
// The arrow MutationObserver starts here; call destroy() to disconnect it.
export function createBoardView({ elements }) {
  const {
    board: boardEl,
    coordsFilesTop,
    coordsRanksLeft,
    coordsRanksRight,
    coordsFilesBottom,
    arrowTailDefs,
    stripTop,
    stripBottom,
    main: mainEl,
  } = elements;
  const strips = { top: { el: stripTop }, bottom: { el: stripBottom } };

  function renderCoords(orientation) {
    const horizontal = orientation === 'white' ? FILES : [...FILES].reverse();
    const vertical = orientation === 'white' ? RANKS : [...RANKS].reverse();
    coordsFilesTop?.replaceChildren(...horizontal.map(span));
    coordsFilesBottom?.replaceChildren(...horizontal.map(span));
    coordsRanksLeft?.replaceChildren(...vertical.map(span));
    coordsRanksRight?.replaceChildren(...vertical.map(span));
  }

  function paintArrowTails() {
    if (!arrowTailDefs) return;
    const lines = [...boardEl.querySelectorAll('.cg-shapes line')];
    lines.forEach((line, index) => {
      // Remember the brush color, since the stroke attribute is replaced below.
      const base = line.dataset.base ?? line.getAttribute('stroke');
      if (!base) return;
      line.dataset.base = base;

      const id = `arrow-tail-${index}`;
      let gradient = arrowTailDefs.querySelector(`#${id}`);
      if (!gradient) {
        gradient = document.createElementNS(SVG_NS, 'linearGradient');
        gradient.id = id;
        gradient.setAttribute('gradientUnits', 'userSpaceOnUse');
        for (const offset of ['0', '1']) {
          const stop = document.createElementNS(SVG_NS, 'stop');
          stop.setAttribute('offset', offset);
          stop.setAttribute('stop-opacity', '1');
          gradient.appendChild(stop);
        }
        arrowTailDefs.appendChild(gradient);
      }
      gradient.setAttribute('x1', line.getAttribute('x1'));
      gradient.setAttribute('y1', line.getAttribute('y1'));
      gradient.setAttribute('x2', line.getAttribute('x2'));
      gradient.setAttribute('y2', line.getAttribute('y2'));
      const [tailStop, headStop] = gradient.querySelectorAll('stop');
      // Colors come from theme.css (per page theme), selected by the brush name.
      const name = ARROW_BRUSH_NAMES[base] ?? 'grey';
      tailStop.setAttribute('class', `arrow-tail arrow-${name}`);
      headStop.setAttribute('class', `arrow-head arrow-${name}`);
      line.setAttribute('stroke', `url(#${id})`);
      line.setAttribute('opacity', '1');
    });
    while (arrowTailDefs.children.length > lines.length) arrowTailDefs.lastElementChild.remove();
  }

  // Chessground redraws its shapes on its own (while dragging, on moves, on setShapes),
  // so the tails are repainted whenever arrow lines change.
  const arrowObserver = new MutationObserver(() => {
    arrowObserver.disconnect();
    paintArrowTails();
    observeArrows();
  });
  function observeArrows() {
    arrowObserver.observe(boardEl, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['x1', 'y1', 'x2', 'y2', 'stroke', 'opacity'],
    });
  }
  observeArrows();

  // One chip per wing: O-O (kingside) and O-O-O (queenside). Filled while the right is held,
  // dashed and struck through once it is lost. Hovering shows the same text in the tooltip.
  function renderCastling(container, side, rights) {
    const name = side === 'w' ? 'White' : 'Black';
    const chips = [
      ['K', 'O-O', 'kingside'],
      ['Q', 'O-O-O', 'queenside'],
    ].map(([key, label, wing]) => {
      const held = rights[side][key];
      const chip = document.createElement('span');
      chip.className = `strip-castle ${held ? 'is-on' : 'is-off'}`;
      chip.textContent = label;
      attachTip(chip, [held ? `${name} can castle ${wing}` : `${name} has lost ${wing} castling`]);
      return chip;
    });
    container.replaceChildren(...chips);
  }

  function renderPlayerStrip(strip, side, captured, turn, clock, rights) {
    const opponent = side === 'w' ? 'b' : 'w';
    const items = [];
    // The side's captures are opponent pieces, so the icons use the opponent's colour.
    for (const type of CAPTURE_ORDER) {
      for (let i = 0; i < (captured[side][type] || 0); i += 1) {
        const icon = document.createElement('span');
        icon.className = 'strip-piece';
        icon.style.backgroundImage = `var(--piece-${opponent}${type.toUpperCase()})`;
        items.push(icon);
      }
    }
    const diff = valueOfCounts(captured[side]) - valueOfCounts(captured[opponent]);
    if (diff > 0) {
      const badge = document.createElement('span');
      badge.className = 'strip-diff';
      badge.textContent = `+${diff}`;
      items.push(badge);
    }
    strip.el.querySelector('.strip-captures').replaceChildren(...items);

    const castlingEl = strip.el.querySelector('.strip-castling');
    if (castlingEl) renderCastling(castlingEl, side, rights);

    const clockEl = strip.el.querySelector('.strip-clock');
    clockEl.textContent = formatClockDisplay(clock);
    clockEl.hidden = clock === null;
    strip.el.classList.toggle('is-active', turn === side);
  }

  // turn: 'w' or 'b'. orientation: 'white' or 'black'. fen: the position shown.
  // clockOf(side): remaining time of that side, or null when unknown.
  function renderPlayerStrips({ turn, orientation, fen, showStrips, clockOf }) {
    mainEl?.classList.toggle('strips-off', !showStrips);
    if (!showStrips) return;
    const captured = capturedOf(fen);
    const rights = castlingRightsOf(fen);
    const bottomSide = orientation === 'white' ? 'w' : 'b';
    const topSide = bottomSide === 'w' ? 'b' : 'w';
    renderPlayerStrip(strips.top, topSide, captured, turn, clockOf(topSide), rights);
    renderPlayerStrip(strips.bottom, bottomSide, captured, turn, clockOf(bottomSide), rights);
  }

  return {
    renderCoords,
    renderPlayerStrips,
    destroy() {
      arrowObserver.disconnect();
    },
  };
}
