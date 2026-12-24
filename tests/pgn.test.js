import { describe, expect, it } from 'vitest';
import {
  buildPgn,
  formatClockComment,
  formatClockTag,
  formatCommentText,
  formatEngineEval,
  formatEvalComment,
  formatTagValue,
  lichessGameToPgn,
  parseClock,
  parseEngineEval,
  parsePgnGame,
  parsePgnTags,
} from '../src/pgn.js';
import { START_FEN } from '../src/rules.js';

const GAME_WITH_VARIATIONS = [
  '[Event "Test \\"Quoted\\" Event"]',
  '[Site "?"]',
  '[Date "2024.01.02"]',
  '[Round "1"]',
  '[White "Smith, \\"Jo\\""]',
  '[Black "Doe\\\\Ann"]',
  '[Result "1-0"]',
  '[WhiteElo "2100"]',
  '',
  '1. e4 {Good start [%eval 0.25] [%clk 0:03:00]} 1... e5 $1 2. Nf3 $10 (2. Bc4 Nc6 (2... Nf6 $3) 3. d3) 2... Nc6 {Developing} 3. Bb5 a6 $2 4. Ba4 $6 {[%eval -1.5] [%clk 0:02:59.5] Bad} 4... Nf6 5. O-O 1-0',
].join('\n');

const ENDGAME_FROM_FEN = [
  '[Event "Endgame"]',
  '[SetUp "1"]',
  '[FEN "8/8/1p6/2k4p/7P/2K5/8/8 b - - 0 1"]',
  '[Result "1/2-1/2"]',
  '',
  '1... Kd5 {[%eval #-3] mate soon} $4 2. Kb3 b5 3. Kc3 $14 (3. Kc2 Kc4) 3... Kc5 1/2-1/2',
].join('\n');

describe('parsePgnTags and formatTagValue', () => {
  it('unescapes quotes and backslashes in tag values', () => {
    const tags = parsePgnTags('[A "x\\"y\\\\z"]\n[B "q"]');
    expect(tags).toEqual({ A: 'x"y\\z', B: 'q' });
  });

  it('escapes quotes and backslashes when writing tag values', () => {
    expect(formatTagValue('a"b\\c')).toBe('a\\"b\\\\c');
  });

  it('keeps escaped quotes through a parse and build round-trip', () => {
    const game = parsePgnGame(GAME_WITH_VARIATIONS);
    expect(game.tree.root.metadata.Event).toBe('Test "Quoted" Event');
    expect(game.tree.root.metadata.Black).toBe('Doe\\Ann');
    const output = buildPgn(game.tree);
    expect(output.split('\n')[0]).toBe('[Event "Test \\"Quoted\\" Event"]');
    expect(output).toContain('[Black "Doe\\\\Ann"]');
  });
});

describe('PGN round-trip', () => {
  it('rebuilds a game with variations, comments, eval, clock, NAGs and glyphs', () => {
    const game = parsePgnGame(GAME_WITH_VARIATIONS);
    expect(game).not.toBeNull();
    expect(game.tree.root.fen).toBe(START_FEN);
    const output = buildPgn(game.tree);
    expect(output).toBe("[Event \"Test \\\"Quoted\\\" Event\"]\n[Site \"?\"]\n[Date \"2024.01.02\"]\n[Round \"1\"]\n[White \"Smith, \\\"Jo\\\"\"]\n[Black \"Doe\\\\Ann\"]\n[Result \"1-0\"]\n[WhiteElo \"2100\"]\n\n1. e4 { Good start } { [%eval 0.25] } { [%clk 0:03:00.0] } e5 $1 2. Nf3 $10 (2. Bc4 Nc6 (2... Nf6 $3) 3. d3) 2... Nc6 { Developing } 3. Bb5 a6 $2 4. Ba4 $6 { Bad } { [%eval -1.50] } { [%clk 0:02:59.5] } Nf6 5. O-O 1-0");
    expect(buildPgn(parsePgnGame(output).tree)).toBe(output);
  });

  it('keeps the annotation and variation flags separate', () => {
    const { tree } = parsePgnGame(GAME_WITH_VARIATIONS);
    expect(buildPgn(tree, { includeVariations: false, includeAnnotations: true })).toBe("[Event \"Test \\\"Quoted\\\" Event\"]\n[Site \"?\"]\n[Date \"2024.01.02\"]\n[Round \"1\"]\n[White \"Smith, \\\"Jo\\\"\"]\n[Black \"Doe\\\\Ann\"]\n[Result \"1-0\"]\n[WhiteElo \"2100\"]\n\n1. e4 { Good start } { [%eval 0.25] } { [%clk 0:03:00.0] } e5 $1 2. Nf3 $10 Nc6 { Developing } 3. Bb5 a6 $2 4. Ba4 $6 { Bad } { [%eval -1.50] } { [%clk 0:02:59.5] } Nf6 5. O-O 1-0");
    expect(buildPgn(tree, { includeVariations: true, includeAnnotations: false })).toBe("[Event \"Test \\\"Quoted\\\" Event\"]\n[Site \"?\"]\n[Date \"2024.01.02\"]\n[Round \"1\"]\n[White \"Smith, \\\"Jo\\\"\"]\n[Black \"Doe\\\\Ann\"]\n[Result \"1-0\"]\n[WhiteElo \"2100\"]\n\n1. e4 e5 2. Nf3 (2. Bc4 Nc6 (2... Nf6) 3. d3) 2... Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O 1-0");
    expect(buildPgn(tree, { includeVariations: false, includeAnnotations: false })).toBe("[Event \"Test \\\"Quoted\\\" Event\"]\n[Site \"?\"]\n[Date \"2024.01.02\"]\n[Round \"1\"]\n[White \"Smith, \\\"Jo\\\"\"]\n[Black \"Doe\\\\Ann\"]\n[Result \"1-0\"]\n[WhiteElo \"2100\"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O 1-0");
  });

  it('builds the same text when no options are given as with the defaults', () => {
    const { tree } = parsePgnGame(GAME_WITH_VARIATIONS);
    expect(buildPgn(tree, {})).toBe(buildPgn(tree));
  });

  it('writes a game without headers as movetext only', () => {
    const game = parsePgnGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');
    expect(buildPgn(game.tree)).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');
  });

  it('uses the Result tag as the termination marker only when it is a valid result', () => {
    const game = parsePgnGame('[Result "*"]\n[Round "-"]\n\n1. d4 d5 { a } 2. c4 {b} *');
    expect(buildPgn(game.tree)).toBe('[Result "*"]\n[Round "-"]\n\n1. d4 d5 { a } 2. c4 { b } *');
    const unknown = parsePgnGame('[Result "win"]\n\n1. d4 *');
    expect(buildPgn(unknown.tree)).toBe('[Result "win"]\n\n1. d4 *');
  });
});

describe('FEN and SetUp headers', () => {
  it('starts from a non-standard FEN and writes SetUp and FEN headers', () => {
    const game = parsePgnGame(ENDGAME_FROM_FEN);
    expect(game).not.toBeNull();
    expect(game.tree.root.fen).toBe('8/8/1p6/2k4p/7P/2K5/8/8 b - - 0 1');
    expect(game.tree.root.metadata).toEqual({ Event: 'Endgame', Result: '1/2-1/2' });
    expect(game.end.id).not.toBe(game.tree.root.id);
  });

  it('rebuilds the FEN game with its SetUp and FEN tags and mate eval', () => {
    const game = parsePgnGame(ENDGAME_FROM_FEN);
    const output = buildPgn(game.tree);
    expect(output).toBe("[SetUp \"1\"]\n[FEN \"8/8/1p6/2k4p/7P/2K5/8/8 b - - 0 1\"]\n[Event \"Endgame\"]\n[Result \"1/2-1/2\"]\n\n1... Kd5 $4 { mate soon } { [%eval #-3] } 2. Kb3 b5 3. Kc3 $14 (3. Kc2 Kc4) 3... Kc5 1/2-1/2");
    expect(buildPgn(parsePgnGame(output).tree)).toBe(output);
  });

  it('writes the FEN game without annotations and variations when asked', () => {
    const { tree } = parsePgnGame(ENDGAME_FROM_FEN);
    expect(buildPgn(tree, { includeVariations: false, includeAnnotations: false })).toBe("[SetUp \"1\"]\n[FEN \"8/8/1p6/2k4p/7P/2K5/8/8 b - - 0 1\"]\n[Event \"Endgame\"]\n[Result \"1/2-1/2\"]\n\n1... Kd5 2. Kb3 b5 3. Kc3 Kc5 1/2-1/2");
  });
});

describe('parsePgnGame', () => {
  it('returns null for text that is not a usable game', () => {
    expect(parsePgnGame('')).toBeNull();
    expect(parsePgnGame('1. e4 e5 2. Qh5 Nf6 3. Qxf7 Kd8 4. Qe9 Ke7 5. Nope')).toBeNull();
    expect(parsePgnGame('[FEN "not a fen"]\n\n1. e4 *')).toBeNull();
  });
});

describe('comment and clock helpers', () => {
  it('parses and formats engine evaluations', () => {
    expect(formatEngineEval({ type: 'cp', value: 0.25 })).toBe('+0.25');
    expect(formatEngineEval({ type: 'cp', value: -1.5 })).toBe('-1.50');
    expect(formatEngineEval({ type: 'mate', value: -3 })).toBe('#-3');
    expect(formatEngineEval(null)).toBe('');
    expect(parseEngineEval('x [%eval #-3] y')).toEqual({ type: 'mate', value: -3 });
    expect(parseEngineEval('[%eval 0.5]')).toEqual({ type: 'cp', value: 0.5 });
    expect(parseEngineEval('no eval here')).toBeNull();
    expect(formatEvalComment({ type: 'mate', value: 2 })).toBe('{ [%eval #2] }');
  });

  it('parses and formats clock times', () => {
    expect(parseClock('[%clk 1:02:03.5]')).toBe(3723.5);
    expect(parseClock('[%clk 4:05]')).toBe(245);
    expect(formatClockTag(185.5)).toBe('0:03:05.5');
    expect(formatClockTag(0)).toBe('0:00:00.0');
    expect(formatClockTag(3600.25)).toBe('1:00:00.3');
    expect(formatClockComment(61)).toBe('{ [%clk 0:01:01.0] }');
    expect(formatClockComment('61')).toBe('');
  });

  it('turns brace characters in comment text into parentheses', () => {
    expect(formatCommentText('a } b\n c')).toBe('{ a ) b c }');
    expect(formatCommentText('   ')).toBe('');
  });
});

describe('lichessGameToPgn', () => {
  it('writes headers and clock-annotated movetext from a Lichess game', () => {
    const pgn = lichessGameToPgn({
      id: 'abc',
      rated: true,
      speed: 'blitz',
      winner: 'white',
      createdAt: 1700000000000,
      clock: { initial: 180, increment: 2 },
      moves: 'e4 e5 Nf3',
      clocks: [18000, 17950, 17900],
      players: { white: { user: { name: 'A"b' }, rating: 1500 }, black: { rating: 1400 } },
      opening: { eco: 'C20', name: 'King"s Pawn' },
    });
    expect(pgn).toBe("[Event \"Rated blitz game\"]\n[Site \"https://lichess.org/abc\"]\n[Date \"2023.11.14\"]\n[Round \"-\"]\n[White \"A\\\"b\"]\n[Black \"Black\"]\n[Result \"1-0\"]\n[WhiteElo \"1500\"]\n[BlackElo \"1400\"]\n[TimeControl \"180+2\"]\n[ECO \"C20\"]\n[Opening \"King\\\"s Pawn\"]\n\ne4 { [%clk 0:03:00.0] } e5 { [%clk 0:02:59.5] } Nf3 { [%clk 0:02:59.0] }\n1-0");
    expect(parsePgnGame(pgn)).not.toBeNull();
  });
});
