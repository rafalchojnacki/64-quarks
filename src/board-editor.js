import { isValidFen, positionFromFen, START_FEN } from './rules.js';

// Board editor: a modal Chessground board where the user places pieces, then
// analyzes the result as a new analysis (replacing the current one, like Import).

export const BOARD_EDITOR_PIECE_TYPES = ['k', 'q', 'r', 'b', 'n', 'p'];
export const BOARD_EDITOR_ROLES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
export const BOARD_EDITOR_EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
// Where each castling right's king and rook must stand for the right to be usable.
export const CASTLE_KING_SQUARE = { K: 'e1', Q: 'e1', k: 'e8', q: 'e8' };
export const CASTLE_ROOK_SQUARE = { K: 'h1', Q: 'a1', k: 'h8', q: 'a8' };

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// Map of square name to FEN piece letter, read from a FEN placement field.
export function placementSquares(placement) {
  const squares = new Map();
  placement.split('/').forEach((rankText, rankIndex) => {
    let file = 0;
    for (const ch of rankText) {
      if (/\d/.test(ch)) {
        file += Number(ch);
      } else {
        squares.set(`${FILES[file]}${8 - rankIndex}`, ch);
        file += 1;
      }
    }
  });
  return squares;
}

// Whether en passant on `file` is possible: the side to move has a pawn beside the
// opponent's pawn, which stands on the file in front of the target square. White to
// move: black pawn on d5 (rank 5, origin d7 empty, target d6 empty) and a white pawn
// on c5 or e5. Black to move: the mirror image on ranks 4, 3 and 2.
export function epAvailable(file, squares, side) {
  const white = side === 'w';
  const targetRank = white ? '6' : '3';
  const pawnRank = white ? '5' : '4';
  const originRank = white ? '7' : '2';
  const opponentPawn = white ? 'p' : 'P';
  const ownPawn = white ? 'P' : 'p';
  if (squares.get(`${file}${pawnRank}`) !== opponentPawn) return false;
  if (squares.has(`${file}${targetRank}`) || squares.has(`${file}${originRank}`)) return false;
  const index = FILES.indexOf(file);
  return [index - 1, index + 1].some((neighbour) => {
    const neighbourFile = FILES[neighbour];
    return neighbourFile !== undefined && squares.get(`${neighbourFile}${pawnRank}`) === ownPawn;
  });
}

// Returns a message describing why the editor's position cannot be analyzed, or null.
export function boardEditorProblem({ squares, fen }) {
  const count = (letter) => [...squares.values()].filter((value) => value === letter).length;
  if (count('K') !== 1 || count('k') !== 1) return 'Each side needs exactly one king.';
  for (const [square, letter] of squares) {
    if ((letter === 'P' || letter === 'p') && (square[1] === '1' || square[1] === '8')) {
      return 'Pawns cannot stand on the first or last rank.';
    }
  }
  if (!positionFromFen(fen)) return 'This position is illegal, for example because the side not to move is in check.';
  return null;
}

// Builds the editor UI on the given elements. Dependencies are injected:
//   Chessground, createDialog, createDropdown: as exported by the library and ui.js.
//   getPieceSet(): name of the active piece set.
//   getAnalysisState(): { fen, willOverride } for the current analysis, used on open.
//   onAnalyze(fen): imports the FEN as the new analysis; returns true on success.
// Returns { open, close, setPosition, isOpen }.
export function createBoardEditor({
  elements,
  Chessground,
  createDialog,
  createDropdown,
  getPieceSet,
  getAnalysisState,
  onAnalyze,
}) {
  const {
    dialog,
    close: closeBtn,
    boardEl,
    palette,
    eraseBtn,
    sideInputs,
    castleBoxes,
    fenInput,
    epBtn,
    epLabel,
    epList,
    warning,
    error,
    startBtn,
    clearBtn,
    analyzeBtn,
  } = elements;
  const epItems = [...epList.querySelectorAll('.eval-dd-item')];

  let ground = null;
  // null (drag pieces), 'erase', or a palette code such as 'wk' or 'bp'.
  let tool = null;
  // The en passant file chosen in the dropdown, or '-' for None.
  let ep = '-';

  // Reads the editor's board, side to move, castling and en passant into a full
  // FEN. Castling boxes whose king or rook is not on its home square are disabled
  // and ignored. An en passant file that is no longer possible is reset to None.
  function readState() {
    const placement = ground.getFen();
    const squares = placementSquares(placement);
    const side = sideInputs.find((input) => input.checked)?.value ?? 'w';
    let castling = '';
    for (const box of castleBoxes) {
      const flag = box.dataset.castle;
      const white = flag === flag.toUpperCase();
      const available =
        squares.get(CASTLE_KING_SQUARE[flag]) === (white ? 'K' : 'k') &&
        squares.get(CASTLE_ROOK_SQUARE[flag]) === (white ? 'R' : 'r');
      box.disabled = !available;
      if (available && box.checked) castling += flag;
    }
    for (const item of epItems) {
      if (item.dataset.value === '-') continue;
      // Only the files where a capture is possible are listed.
      item.hidden = !epAvailable(item.dataset.value, squares, side);
    }
    if (ep !== '-' && !epAvailable(ep, squares, side)) {
      setEp('-');
    }
    let epSquare = '-';
    if (ep !== '-') {
      epSquare = `${ep}${side === 'w' ? '6' : '3'}`;
    }
    return { squares, fen: `${placement} ${side} ${castling || '-'} ${epSquare} 0 1` };
  }

  function sync() {
    if (!ground) return;
    const problem = boardEditorProblem(readState());
    error.textContent = problem ?? '';
    analyzeBtn.disabled = Boolean(problem);
    // Keep the FEN field in step with the board, but never overwrite text being typed.
    if (document.activeElement !== fenInput) {
      fenInput.value = readState().fen;
      fenInput.removeAttribute('aria-invalid');
    }
    // Chessground caches the board's on-screen position for click mapping. Showing
    // or hiding the message can move the board, so drop that cache after each sync.
    ground.state.dom.bounds.clear();
  }

  function setEp(value) {
    ep = value;
    epLabel.textContent = epItems.find((item) => item.dataset.value === value)?.textContent ?? 'None';
    for (const item of epItems) {
      const selected = item.dataset.value === value;
      item.classList.toggle('selected', selected);
      item.setAttribute('aria-selected', String(selected));
    }
  }

  const epDropdown = createDropdown({
    button: epBtn,
    menu: epList,
    container: epBtn.parentElement,
  });

  function setTool(next) {
    tool = next;
    for (const btn of palette.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.tool === next));
    }
    // While a tool is active, a press places or erases instead of dragging.
    ground.set({
      movable: { free: !next },
      draggable: { enabled: !next, deleteOnDropOff: true },
    });
  }

  function buildPalette() {
    const buttons = [];
    for (const color of ['w', 'b']) {
      for (const type of BOARD_EDITOR_PIECE_TYPES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.tool = `${color}${type}`;
        const label = `${color === 'w' ? 'White' : 'Black'} ${BOARD_EDITOR_ROLES[type]}`;
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.setAttribute('aria-pressed', 'false');
        const img = document.createElement('img');
        img.src = `${import.meta.env.BASE_URL}piece/${getPieceSet()}/${color}${type.toUpperCase()}.svg`;
        img.alt = '';
        btn.appendChild(img);
        buttons.push(btn);
      }
    }
    // The erase button lives in the palette too, so it is kept as the last cell.
    palette.replaceChildren(...buttons, eraseBtn);
  }

  function onSquare(key) {
    if (!tool) return;
    if (tool === 'erase') {
      ground.setPieces(new Map([[key, undefined]]));
    } else {
      const color = tool[0] === 'w' ? 'white' : 'black';
      const role = BOARD_EDITOR_ROLES[tool[1]];
      ground.setPieces(new Map([[key, { color, role }]]));
    }
    sync();
  }

  function createGround() {
    ground = Chessground(boardEl, {
      fen: START_FEN,
      orientation: 'white',
      coordinates: false,
      viewOnly: false,
      selectable: { enabled: false },
      movable: { free: true, color: 'both', events: { after: sync } },
      draggable: { enabled: true, showGhost: true, deleteOnDropOff: true },
      premovable: { enabled: false },
      drawable: { enabled: false },
      events: { select: onSquare, change: sync },
    });
  }

  function setPosition(fen) {
    const [placement, side = 'w', castling = '-', epField = '-'] = fen.trim().split(/\s+/);
    ground.set({ fen: placement });
    for (const input of sideInputs) input.checked = input.value === side;
    for (const box of castleBoxes) box.checked = castling.includes(box.dataset.castle);
    setEp(epField === '-' ? '-' : epField[0]);
    sync();
  }

  const modal = createDialog({
    root: dialog,
    initialFocus: () => closeBtn,
  });

  function open() {
    const { fen, willOverride } = getAnalysisState();
    if (!ground) createGround();
    epDropdown.close();
    buildPalette();
    setPosition(fen);
    setTool(null);
    warning.hidden = !willOverride;
    modal.open();
  }

  function close() {
    modal.close();
  }

  function analyze() {
    const { fen } = readState();
    if (!onAnalyze(fen)) {
      error.textContent = 'Could not analyze this position.';
      return;
    }
    close();
  }

  // No close-on-backdrop-click here: a piece dragged off the board can release
  // over the backdrop, and the click would then close the editor.
  closeBtn.addEventListener('click', close);
  palette.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    setTool(tool === btn.dataset.tool ? null : btn.dataset.tool);
  });
  sideInputs.forEach((input) => input.addEventListener('change', sync));
  castleBoxes.forEach((box) => box.addEventListener('change', sync));
  // Typing a valid FEN moves the editor to that position; an invalid one is only flagged.
  fenInput.addEventListener('input', () => {
    const fen = fenInput.value.trim();
    if (!isValidFen(fen) || !positionFromFen(fen)) {
      fenInput.setAttribute('aria-invalid', 'true');
      return;
    }
    fenInput.removeAttribute('aria-invalid');
    setPosition(fen);
  });
  fenInput.addEventListener('blur', sync);
  epItems.forEach((item) => {
    item.addEventListener('click', () => {
      epDropdown.close();
      setEp(item.dataset.value);
      sync();
    });
  });
  startBtn.addEventListener('click', () => setPosition(START_FEN));
  clearBtn.addEventListener('click', () => setPosition(BOARD_EDITOR_EMPTY_FEN));
  analyzeBtn.addEventListener('click', analyze);

  return { open, close, setPosition, isOpen: modal.isOpen };
}
