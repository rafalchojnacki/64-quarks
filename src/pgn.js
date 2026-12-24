// PGN reading and writing. Pure functions over FEN strings, the move tree and
// parsed PGN data: no DOM, no board state, no rendering. main.js applies the
// results to the UI.
import { parsePgn } from 'chessops/pgn';
import { MoveTree, MOVE_GLYPH_BY_ID, POSITION_GLYPH_BY_ID, isValidEngineEval } from './tree.js';
import { fenOf, isValidFen, playSan, positionFromFen, START_FEN } from './rules.js';

export const DERIVED_TAGS = new Set(['FEN', 'SetUp']);

export function metadataFromHeaders(headers) {
  const metadata = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!DERIVED_TAGS.has(key) && typeof value === 'string') metadata[key] = value;
  }
  return metadata;
}

// Reads the tag pairs written in a PGN, honouring \" and \\ escapes in values.
// Only explicit tags are returned; chessops would also fill in default headers.
export function parsePgnTags(pgn) {
  const tagLine = /^[ \t]*\[(\w+)[ \t]+"((?:[^"\\\n]|\\.)*)"[ \t]*\][ \t]*$/gm;
  const tags = {};
  for (const match of pgn.matchAll(tagLine)) {
    tags[match[1]] = match[2].replace(/\\(.)/g, '$1');
  }
  return tags;
}

export function formatTagValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// Returns the PGN tag lines for the tree: the metadata, plus SetUp/FEN when the
// tree does not start from the standard position. Also returns the termination
// marker, taken from the Result tag when it is a valid result.
export function pgnHeaderLines(root) {
  const lines = [];
  if (root.fen !== START_FEN) {
    lines.push('[SetUp "1"]', `[FEN "${root.fen}"]`);
  }
  for (const [key, value] of Object.entries(root.metadata || {})) {
    if (DERIVED_TAGS.has(key)) continue;
    lines.push(`[${key} "${formatTagValue(value)}"]`);
  }
  const result = root.metadata?.Result;
  const termination = ['1-0', '0-1', '1/2-1/2', '*'].includes(result) ? result : '*';
  return { lines, termination };
}

export function assemblePgn(lines, movetext, termination) {
  const body = `${movetext} ${termination}`.trim();
  return lines.length ? `${lines.join('\n')}\n\n${body}` : body;
}

export function formatEngineEval(engineEval) {
  if (!isValidEngineEval(engineEval)) return '';
  if (engineEval.type === 'mate') {
    return `#${engineEval.value}`;
  }
  return `${engineEval.value > 0 ? '+' : ''}${engineEval.value.toFixed(2)}`;
}

export function parseEngineEval(comment) {
  if (!comment) return null;
  const match = /\[%eval\s+([^\]]+)\]/i.exec(comment);
  if (!match) return null;
  const raw = match[1].trim();
  if (raw.startsWith('#')) {
    const mate = Number(raw.slice(1));
    return Number.isInteger(mate) ? { type: 'mate', value: mate } : null;
  }
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? { type: 'cp', value } : null;
}

// Remaining time from a PGN [%clk h:mm:ss] or [%clk m:ss] comment, in seconds.
export function parseClock(comment) {
  if (!comment) return null;
  const match = /\[%clk\s+(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\]/i.exec(comment);
  if (!match) return null;
  const [, hours = '0', minutes, seconds] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

// Free text of a PGN comment, with [%...] commands (eval, clock, ...) removed.
export function parseCommentText(comment) {
  if (!comment) return '';
  return comment.replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
}

// PGN clock tag value for a number of seconds, e.g. 185.5 -> "0:03:05.5".
export function formatClockTag(seconds) {
  const tenths = Math.max(0, Math.round(seconds * 10));
  const hours = Math.floor(tenths / 36000);
  const minutes = Math.floor((tenths % 36000) / 600);
  const secs = ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
  return `${hours}:${String(minutes).padStart(2, '0')}:${secs}`;
}

// Clock shown in the player strips: "4:32" or "9.4" under ten seconds.
export function formatClockDisplay(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '';
  const total = Math.max(0, seconds);
  if (total < 10) return total.toFixed(1);
  const whole = Math.floor(total);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

export function formatEvalComment(engineEval) {
  if (!isValidEngineEval(engineEval)) return '';
  if (engineEval.type === 'mate') return `{ [%eval #${engineEval.value}] }`;
  return `{ [%eval ${engineEval.value.toFixed(2)}] }`;
}

export function formatClockComment(clock) {
  if (typeof clock !== 'number' || !Number.isFinite(clock)) return '';
  return `{ [%clk ${formatClockTag(clock)}] }`;
}

// PGN brace comment for the text of a move. Braces cannot appear inside one, so
// a closing brace in the text is written as a parenthesis.
export function formatCommentText(text) {
  const clean = String(text).replace(/\}/g, ')').replace(/\s+/g, ' ').trim();
  return clean ? `{ ${clean} }` : '';
}

export function formatMoveToken(node, forceNumber, includeAnnotations = true) {
  const parts = [];
  if (node.color === 'w') parts.push(`${node.moveNumber}. ${node.san}`);
  else parts.push(forceNumber ? `${node.moveNumber}... ${node.san}` : node.san);
  if (includeAnnotations) {
    if (MOVE_GLYPH_BY_ID.has(node.moveGlyph)) parts.push(`$${node.moveGlyph}`);
    if (POSITION_GLYPH_BY_ID.has(node.positionGlyph)) parts.push(`$${node.positionGlyph}`);
    const commentText = formatCommentText(node.comment || '');
    if (commentText) parts.push(commentText);
    const evalComment = formatEvalComment(node.engineEval);
    if (evalComment) parts.push(evalComment);
    const clockComment = formatClockComment(node.clock);
    if (clockComment) parts.push(clockComment);
  }
  return parts.join(' ');
}

const defaultMainOf = (node) => node.children.find((child) => child.id === node.mainChildId) || null;

// Formats the line that starts at `first` (a child of `parent`) and continues
// along main children. PGN places a variation after the move it replaces, so
// the other children of a main-line move are emitted right after that move.
// Variation roots are not main children, so their siblings are not emitted
// again inside the variation (that would recurse forever).
// Options: forceNumber (print the move number before a black move), firstIsMain
// (whether `first` continues the main line), mainOf (main child of a node),
// includeVariations and includeAnnotations (glyphs, comments, eval and clock).
export function formatLine(first, parent, {
  forceNumber = true,
  firstIsMain = true,
  mainOf = defaultMainOf,
  includeVariations = true,
  includeAnnotations = true,
} = {}) {
  const tokens = [];
  let node = first;
  let owner = parent;
  let isMain = firstIsMain;
  let force = forceNumber;
  while (node) {
    tokens.push(formatMoveToken(node, force, includeAnnotations));
    const alternatives = includeVariations && isMain ? owner.children.filter((child) => child.id !== node.id) : [];
    for (const alternative of alternatives) {
      const variation = formatLine(alternative, owner, { forceNumber: true, firstIsMain: false, mainOf, includeVariations, includeAnnotations });
      tokens.push(`(${variation.join(' ')})`);
    }
    force = alternatives.length > 0;
    owner = node;
    node = mainOf(node);
    isMain = true;
  }
  return tokens;
}

// Full PGN text for a move tree: tag pairs, then the mainline with its variations.
export function buildPgn(tree, options = {}) {
  const includeVariations = options.includeVariations !== false;
  const includeAnnotations = options.includeAnnotations !== false;
  const { lines, termination } = pgnHeaderLines(tree.root);
  const main = tree.mainChildOf(tree.root);
  const movetext = main
    ? formatLine(main, tree.root, { mainOf: (node) => tree.mainChildOf(node), includeVariations, includeAnnotations }).join(' ')
    : '';
  return assemblePgn(lines, movetext, termination);
}

// Glyph ids for the NAGs of a move: the first move assessment ($1-$6) and the
// first position assessment ($10-$19) that the app knows. Other NAGs are dropped.
export function glyphsFromNags(nags = []) {
  return {
    moveGlyph: nags.find((nag) => MOVE_GLYPH_BY_ID.has(nag)) ?? null,
    positionGlyph: nags.find((nag) => POSITION_GLYPH_BY_ID.has(nag)) ?? null,
  };
}

// Copies the move tree of a parsed PGN node under `parent`. The first child of
// each node is its main continuation; the others are variations. Every move is
// replayed from its parent's FEN, so each branch gets its own positions.
export function importPgnChildren(imported, source, parent) {
  source.children.forEach((child) => {
    const { san, comments = [], startingComments = [], nags = [] } = child.data;
    const position = positionFromFen(parent.fen);
    if (!position) throw new Error('Invalid position');
    const move = playSan(position, san);
    if (!move) throw new Error(`Illegal move ${san}`);
    const text = [...startingComments, ...comments].join(' ');
    const entry = imported.addChild(parent, {
      fen: fenOf(position),
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      moveNumber: move.moveNumber,
      color: move.color,
      ...glyphsFromNags(nags),
      engineEval: parseEngineEval(text),
      clock: parseClock(text),
      comment: parseCommentText(text),
    });
    importPgnChildren(imported, child, entry);
  });
}

// Parses PGN text into a new move tree. Returns null when the text is not a
// usable game. `end` is the last node of the mainline, where the game starts.
export function parsePgnGame(pgn) {
  try {
    const tags = parsePgnTags(pgn);
    const [parsed] = parsePgn(pgn);
    if (!parsed) return null;
    if (!parsed.moves.children.length && !Object.keys(tags).length) return null;
    const rootFen = tags.FEN || START_FEN;
    if (!isValidFen(rootFen)) return null;
    if (!positionFromFen(rootFen)) return null;

    const tree = new MoveTree(rootFen, metadataFromHeaders(tags));
    importPgnChildren(tree, parsed.moves, tree.root);

    // The mainline ends at the last node reached by following main children.
    let end = tree.root;
    while (end.mainChildId) {
      end = end.children.find((child) => child.id === end.mainChildId);
    }
    return { tree, end };
  } catch {
    return null;
  }
}

export function lichessGameResult(game) {
  if (game.winner === 'white') return '1-0';
  if (game.winner === 'black') return '0-1';
  return '1/2-1/2';
}

export function lichessGameDate(game) {
  const date = new Date(game.createdAt || Date.now());
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export function lichessTimeControl(game) {
  const clock = game.clock;
  if (!clock || typeof clock.initial !== 'number') return null;
  const inc = typeof clock.increment === 'number' ? clock.increment : 0;
  return `${clock.initial}+${inc}`;
}

export function lichessGameToPgn(game) {
  const white = game.players?.white?.user?.name || 'White';
  const black = game.players?.black?.user?.name || 'Black';
  const whiteElo = game.players?.white?.rating;
  const blackElo = game.players?.black?.rating;
  const result = lichessGameResult(game);
  const date = lichessGameDate(game);
  const tc = lichessTimeControl(game);
  const event = game.arenaTour?.name || `${game.rated ? 'Rated' : 'Casual'} ${game.speed || ''} game`.trim();
  const lines = [
    `[Event "${event}"]`,
    `[Site "https://lichess.org/${game.id}"]`,
    `[Date "${date}"]`,
    `[Round "-"]`,
    `[White "${String(white).replace(/"/g, '\\"')}"]`,
    `[Black "${String(black).replace(/"/g, '\\"')}"]`,
    `[Result "${result}"]`,
  ];
  if (whiteElo) lines.push(`[WhiteElo "${whiteElo}"]`);
  if (blackElo) lines.push(`[BlackElo "${blackElo}"]`);
  if (tc) lines.push(`[TimeControl "${tc}"]`);
  if (game.opening?.eco) lines.push(`[ECO "${game.opening.eco}"]`);
  if (game.opening?.name) lines.push(`[Opening "${String(game.opening.name).replace(/"/g, '\\"')}"]`);
  lines.push('');
  const sans = String(game.moves || '').split(' ').filter(Boolean);
  const clocks = Array.isArray(game.clocks) ? game.clocks : [];
  // Lichess reports the clock after each ply in centiseconds.
  const movetext = sans
    .map((san, index) => (typeof clocks[index] === 'number' ? `${san} { [%clk ${formatClockTag(clocks[index] / 100)}] }` : san))
    .join(' ');
  lines.push(movetext);
  lines.push(result);
  return lines.join('\n');
}
