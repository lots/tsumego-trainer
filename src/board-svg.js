// Renders the go board as an inline SVG string and exposes the geometry needed
// to turn pointer events into board coordinates.
import { transformRect } from './symmetry.js'

const CELL = 60
// Wide enough for two-digit row numbers (19) plus the wood margin on the left.
const PAD = 54

export function colLabel(x) {
  // Go column letters skip I: A B C D E F G H J K L M N O P Q R S T
  return String.fromCharCode(65 + (x < 8 ? x : x + 1))
}
export function rowLabel(y, size) {
  return String(Math.max(1, size - y))
}

export function boardGeometry(puzzle, viewMode = 'crop', form = 0) {
  const base = (puzzle.view && (puzzle.view[viewMode] || puzzle.view.crop)) || { x0: 0, x1: puzzle.size - 1, y0: 0, y1: puzzle.size - 1 }
  // "4 corners, 8 variations": the crop window follows the displayed orientation.
  const v = transformRect(form, base, puzzle.size)
  const cols = v.x1 - v.x0 + 1
  const rows = v.y1 - v.y0 + 1
  return {
    x0: v.x0, y0: v.y0, cols, rows,
    cell: CELL, pad: PAD,
    width: PAD * 2 + (cols - 1) * CELL,
    height: PAD * 2 + (rows - 1) * CELL,
  }
}

function starPoints(size) {
  if (size === 19) return [3, 9, 15]
  if (size === 13) return [3, 6, 9]
  if (size === 9) return [2, 4, 6]
  return []
}

/**
 * @param {object} o
 * @param {object} o.puzzle  buildPuzzle() result
 * @param {object} o.board   GoBoard instance (signMap is used)
 * @param {object} o.geom    boardGeometry() result
 * @param {boolean} o.interactive  show a hover ghost for the side to play
 * @param {{x:number,y:number,color?:string}|null} o.lastMove
 * @param {{x:number,y:number}|null} o.hint
 * @param {{x:number,y:number,color:string}|null} o.wrongGuess
 * @param {Array<{n:number,color:string,x:number,y:number,captures?:number}>|null} [o.numbers]
 *        numbered answer moves (shown after "Show answer"); stones with a number
 *        get that number inside and a "+N" badge when the move captured stones
 */
export function renderBoardSvg({ puzzle, board, geom, interactive, lastMove, hint, wrongGuess, numbers = null }) {
  const { x0, y0, cols, rows, cell, pad, width, height } = geom
  const size = puzzle.size
  const cx = (x) => pad + (x - x0) * cell
  const cy = (y) => pad + (y - y0) * cell
  const gridW = (cols - 1) * cell
  const gridH = (rows - 1) * cell
  const woodX = pad - 0.86 * cell
  const woodY = pad - 0.86 * cell
  const parts = []

  parts.push(`<svg class="goban-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Go board">`)
  parts.push(`<defs>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ecc78d"/>
      <stop offset="0.45" stop-color="#e2b771"/>
      <stop offset="1" stop-color="#d6a45a"/>
    </linearGradient>
    <pattern id="grain" width="260" height="46" patternUnits="userSpaceOnUse">
      <path d="M0 16 Q 65 6 130 16 T 260 16" fill="none" stroke="#7c5220" stroke-opacity="0.10" stroke-width="1.3"/>
      <path d="M0 34 Q 65 26 130 34 T 260 34" fill="none" stroke="#7c5220" stroke-opacity="0.07" stroke-width="1.1"/>
    </pattern>
    <radialGradient id="blackStone" cx="35%" cy="28%" r="78%">
      <stop offset="0" stop-color="#6a6a6a"/>
      <stop offset="0.42" stop-color="#2a2a2a"/>
      <stop offset="1" stop-color="#050505"/>
    </radialGradient>
    <radialGradient id="whiteStone" cx="35%" cy="28%" r="78%">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.55" stop-color="#f7f3e9"/>
      <stop offset="1" stop-color="#cbc3b2"/>
    </radialGradient>
    <filter id="stoneShadow" x="-40%" y="-40%" width="180%" height="180%">
      <feDropShadow dx="0" dy="1.7" stdDeviation="1.3" flood-color="#3c2a12" flood-opacity="0.42"/>
    </filter>
  </defs>`)

  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="transparent"/>`)
  parts.push(`<rect x="${woodX}" y="${woodY}" width="${gridW + 1.72 * cell}" height="${gridH + 1.72 * cell}" rx="20" fill="url(#wood)"/>`)
  parts.push(`<rect x="${woodX}" y="${woodY}" width="${gridW + 1.72 * cell}" height="${gridH + 1.72 * cell}" rx="20" fill="url(#grain)"/>`)

  // grid lines
  for (let i = 0; i < cols; i += 1) {
    const gx = x0 + i
    const edge = gx === 0 || gx === size - 1
    parts.push(`<line x1="${cx(gx)}" y1="${cy(y0)}" x2="${cx(gx)}" y2="${cy(y0 + rows - 1)}" stroke="#32230f" stroke-width="${edge ? 2.4 : 1.15}" stroke-opacity="${edge ? 0.9 : 0.8}" stroke-linecap="round"/>`)
  }
  for (let j = 0; j < rows; j += 1) {
    const gy = y0 + j
    const edge = gy === 0 || gy === size - 1
    parts.push(`<line x1="${cx(x0)}" y1="${cy(gy)}" x2="${cx(x0 + cols - 1)}" y2="${cy(gy)}" stroke="#32230f" stroke-width="${edge ? 2.4 : 1.15}" stroke-opacity="${edge ? 0.9 : 0.8}" stroke-linecap="round"/>`)
  }

  // star points
  const stars = starPoints(size)
  for (const sx of stars) {
    for (const sy of stars) {
      if (sx < x0 || sx > x0 + cols - 1 || sy < y0 || sy > y0 + rows - 1) continue
      parts.push(`<circle cx="${cx(sx)}" cy="${cy(sy)}" r="${cell * 0.075}" fill="#32230f" fill-opacity="0.85"/>`)
    }
  }

  // coordinates
  parts.push(`<g class="coords" font-size="${Math.max(13, cell * 0.245)}" fill="#4a361d" fill-opacity="0.82" font-family="Segoe UI, system-ui, sans-serif" font-weight="600">`)
  for (let i = 0; i < cols; i += 1) {
    const gx = x0 + i
    parts.push(`<text x="${cx(gx)}" y="${pad + gridH + cell * 0.72}" text-anchor="middle">${colLabel(gx)}</text>`)
  }
  for (let j = 0; j < rows; j += 1) {
    const gy = y0 + j
    parts.push(`<text x="${pad - cell * 0.50}" y="${cy(gy) + cell * 0.085}" text-anchor="end">${rowLabel(gy, size)}</text>`)
  }
  parts.push(`</g>`)

  // stones
  const signMap = board.signMap
  let stonesSvg = ''
  let markerSvg = ''
  const numberedKeys = new Set((numbers || []).map((mv) => `${mv.x},${mv.y}`))
  for (let gy = y0; gy <= y0 + rows - 1; gy += 1) {
    for (let gx = x0; gx <= x0 + cols - 1; gx += 1) {
      const sign = signMap[gy] && signMap[gy][gx]
      if (!sign) continue
      const isLast = lastMove && lastMove.x === gx && lastMove.y === gy && !numberedKeys.has(`${gx},${gy}`)
      const fill = sign > 0 ? 'url(#blackStone)' : 'url(#whiteStone)'
      const stroke = sign > 0 ? 'none' : '#b9ae97'
      stonesSvg += `<circle class="stone ${sign > 0 ? 'b' : 'w'}${isLast ? ' last' : ''}" cx="${cx(gx)}" cy="${cy(gy)}" r="${cell * 0.468}" fill="${fill}" stroke="${stroke}" stroke-width="${sign > 0 ? 0 : 0.9}" filter="url(#stoneShadow)"/>`
      if (isLast) {
        markerSvg += `<circle class="last-dot" cx="${cx(gx)}" cy="${cy(gy)}" r="${cell * 0.105}" fill="${sign > 0 ? '#f4eedf' : '#2a2318'}" pointer-events="none"/>`
      }
    }
  }
  parts.push(`<g class="stones">${stonesSvg}</g>`)
  parts.push(`<g class="markers">${markerSvg}</g>`)

  if (wrongGuess && within(wrongGuess, geom)) {
    const wSign = wrongGuess.color === 'B' ? 1 : -1
    parts.push(`<g class="wrong-guess" pointer-events="none">
      <circle cx="${cx(wrongGuess.x)}" cy="${cy(wrongGuess.y)}" r="${cell * 0.468}" fill="${wSign > 0 ? 'url(#blackStone)' : 'url(#whiteStone)'}" opacity="0.62"/>
      <path d="M${cx(wrongGuess.x) - cell * 0.24} ${cy(wrongGuess.y) - cell * 0.24} L${cx(wrongGuess.x) + cell * 0.24} ${cy(wrongGuess.y) + cell * 0.24} M${cx(wrongGuess.x) + cell * 0.24} ${cy(wrongGuess.y) - cell * 0.24} L${cx(wrongGuess.x) - cell * 0.24} ${cy(wrongGuess.y) + cell * 0.24}" stroke="#c43a1f" stroke-width="${cell * 0.085}" stroke-linecap="round" fill="none"/>
    </g>`)
  }

  if (hint && within(hint, geom)) {
    parts.push(`<circle class="hint-ring" cx="${cx(hint.x)}" cy="${cy(hint.y)}" r="${cell * 0.44}" fill="none" stroke="#c73c1c" stroke-width="${cell * 0.07}" stroke-dasharray="${cell * 0.16} ${cell * 0.12}" stroke-linecap="round" pointer-events="none"/>`)
  }

  if (Array.isArray(numbers) && numbers.length) {
    parts.push(`<g class="answer-numbers" font-family="Segoe UI, system-ui, sans-serif" font-weight="700" text-anchor="middle" pointer-events="none">`)
    for (const mv of numbers) {
      if (!within(mv, geom)) continue
      const fs = cell * (mv.n >= 100 ? 0.30 : mv.n >= 10 ? 0.36 : 0.44)
      parts.push(`<text class="answer-number" x="${cx(mv.x)}" y="${cy(mv.y)}" font-size="${fs}" fill="${mv.color === 'B' ? '#f6f0e2' : '#2b2418'}" dominant-baseline="central">${mv.n}</text>`)
      if (mv.captures > 0) {
        // Capture badge: stone radius is 0.468 × cell; the badge radius is
        // 0.175 × cell ≈ 37% of the stone radius (was 0.235 ≈ 50%).
        const bx = cx(mv.x) + cell * 0.33
        const by = cy(mv.y) - cell * 0.36
        const label = `+${mv.captures}`
        const fs = cell * (label.length >= 3 ? 0.125 : 0.15)
        parts.push(`<g class="capture-badge"><circle cx="${bx}" cy="${by}" r="${cell * 0.175}" fill="#b4472e" stroke="#fffdf8" stroke-width="${cell * 0.028}"/><text x="${bx}" y="${by}" font-size="${fs}" fill="#fff" dominant-baseline="central">${label}</text></g>`)
      }
    }
    parts.push(`</g>`)
  }

  parts.push(`<circle id="ghost" class="ghost" cx="-200" cy="-200" r="${cell * 0.468}" fill="${puzzle.toPlay === 'B' ? 'url(#blackStone)' : 'url(#whiteStone)'}" opacity="0" pointer-events="none"/>`)
  parts.push(`</svg>`)

  return {
    svg: parts.join(''),
    geom,
    interactive: !!interactive,
    ghostFill: puzzle.toPlay === 'B' ? 'url(#blackStone)' : 'url(#whiteStone)',
  }
}

function within(p, geom) {
  return p && p.x >= geom.x0 && p.x <= geom.x0 + geom.cols - 1 && p.y >= geom.y0 && p.y <= geom.y0 + geom.rows - 1
}

/** Convert a pointer event (clientX/clientY) to board coords, or null. */
export function pointFromEvent(ev, svg, geom) {
  const rect = svg.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  const ux = (ev.clientX - rect.left) * (geom.width / rect.width)
  const uy = (ev.clientY - rect.top) * (geom.height / rect.height)
  const ix = Math.round((ux - geom.pad) / geom.cell)
  const iy = Math.round((uy - geom.pad) / geom.cell)
  if (ix < 0 || iy < 0 || ix >= geom.cols || iy >= geom.rows) return null
  const dx = ux - (geom.pad + ix * geom.cell)
  const dy = uy - (geom.pad + iy * geom.cell)
  if (Math.hypot(dx, dy) > geom.cell * 0.62) return null
  return { x: geom.x0 + ix, y: geom.y0 + iy }
}

export function ghostPosition(ev, svg, geom) {
  const rect = svg.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  const ux = (ev.clientX - rect.left) * (geom.width / rect.width)
  const uy = (ev.clientY - rect.top) * (geom.height / rect.height)
  const ix = Math.round((ux - geom.pad) / geom.cell)
  const iy = Math.round((uy - geom.pad) / geom.cell)
  if (ix < 0 || iy < 0 || ix >= geom.cols || iy >= geom.rows) return null
  return { x: geom.x0 + ix, y: geom.y0 + iy, ux: geom.pad + ix * geom.cell, uy: geom.pad + iy * geom.cell }
}
