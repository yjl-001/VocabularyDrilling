/* global window, document, location, fetch, clearTimeout, setTimeout, ResizeObserver */
const $ = id => document.getElementById(id)
const icons = {
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M12 7.5a4.5 4.5 0 1 0 .01 0',
  moon: 'M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  branch: 'M6 3v12m0 0c0-5 12 0 12-7M6 15a3 3 0 1 0 .01 0M18 2a3 3 0 1 0 .01 0',
  refresh: 'M21 5v6h-6M3 19v-6h6M20 10a8.5 8.5 0 0 0-15-3M4 14a8.5 8.5 0 0 0 15 3',
  search: 'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  home: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  fit: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
  merged: 'M12 2a10 10 0 1 0 .01 0M7.5 12l3 3 6-6',
  ready: 'M12 2a10 10 0 1 0 .01 0M10 8l6 4-6 4z',
  active: 'M12 2a10 10 0 1 0 10 10M12 6v6l4 2',
  review: 'M5 3v12M5 15a3 3 0 1 0 .01 0M18 15a3 3 0 1 0 .01 0M18 15V8q0-3-3-3h-4m3-3-3 3 3 3',
  blocked: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  warn: 'M12 3 2 21h20L12 3Zm0 6v5m0 3v.2',
  dots: 'M12 2a10 10 0 1 0 .01 0M8 12h.1m3.9 0h.1m3.9 0h.1',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  link: 'M14 3h7v7m0-7L10 14m0-10H4v16h16v-6',
  plus: 'M5 12h14m-7-7v14', minus: 'M5 12h14', close: 'M6 6l12 12M6 18 18 6',
  arrange: 'M3 9h6v6H3zM15 3h6v6h-6zM15 15h6v6h-6zM9 12h3V6h3m-3 6v6h3',
  fullscreen: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M4 4l5 5m11-5-5 5M4 20l5-5m6 0 5 5',
  help: 'M12 2a10 10 0 1 0 .01 0M9 9a3 3 0 1 1 5 2c-1.5 1-2 1-2 3m0 3v.1'
}
const states = {
  merged: ['已合并', 'var(--mint)'], ready: ['可执行', 'var(--blue)'],
  active: ['开发中', 'var(--warning)'], review: ['待评审', 'var(--violet)'],
  changes: ['需修改', 'var(--orange)'], failed: ['CI 失败', 'var(--red)'], blocked: ['等待依赖', 'var(--blocked)']
}
const palette = ['var(--blue)', 'var(--violet)', 'var(--mint)', 'var(--orange)', 'var(--rose)', 'var(--indigo)', 'var(--olive)']
const ciLabels = { passed: '通过', pending: '进行中', failed: '失败', none: '无结果' }
const reviews = { APPROVED: '已批准', CHANGES_REQUESTED: '需修改', REVIEW_REQUIRED: '待评审' }
const WIDTH = 210
const HEIGHT = 106
const STEP = 144
const viewport = $('viewport')
const inspector = $('inspector')
const isFile = location.protocol === 'file:'
const small = () => window.innerWidth <= 720
let data = window.taskGraph
let tasks, byId, visible, positions, links, extent, pitch, columns
let selected = null
let tracking = 'both'
let statusFilter = ''
let groupFilter = ''
let zoom = 1
let x = 0
let y = 0
let timer
let previousView
let returnFilters
let vertical = false
let homeRows = 5

function esc(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function icon(name) {
  return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (icons[name] || icons.warn) + '"/></svg>'
}

function badge(state) {
  return '<span class="badge">' + icon(state) + states[state][0] + '</span>'
}

function time(iso) {
  return iso ? new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '从未同步'
}

function toast(text) {
  clearTimeout(timer)
  $('toast').textContent = text
  $('toast').hidden = false
  timer = setTimeout(() => { $('toast').hidden = true }, 3600)
}

function sidebar() {
  const done = tasks.filter(t => t.status === 'merged').length
  const pct = Math.round(done / tasks.length * 100)
  $('progress').innerHTML = '<div class="ring" style="--p:' + pct + '%"><b>' + pct + '%</b></div>' +
    '<div><strong>项目进度</strong><p><em>' + done + '</em> / ' + tasks.length + ' 已完成</p></div>'
  function row(key, color, label, count, active) {
    return '<button data-key="' + key + '" style="--color:' + color + '" aria-pressed="' + active +
      '" class="' + (active ? 'active' : '') + '">' + label + '<small>' + count + '</small></button>'
  }
  $('statuses').innerHTML = row('', 'var(--secondary)', icon('arrange') + '全部任务', tasks.length, !statusFilter && !groupFilter) +
    Object.entries(states).map(([key, [title, color]]) => {
      const count = tasks.filter(t => t.status === key).length
      if (!count && ['changes', 'failed'].includes(key)) return ''
      return row(key, color, icon(key) + title, count, statusFilter === key)
    }).join('')
  $('groups').innerHTML = Object.entries(data.groups).map(([key, title], i) =>
    row(key, palette[i % palette.length], '<b class="letter">' + key + '</b>' + esc(title.length > 10 ? title.split('与')[0] : title),
      tasks.filter(t => t.group === key).length, groupFilter === key)).join('')
  const stale = data.offline || isFile
  $('sync').classList.toggle('stale', stale)
  $('sync').innerHTML = '<span>' + (data.offline ? 'GitHub 离线' : isFile ? '本地快照' : 'GitHub 已同步') + ' · ' + time(data.remote.syncedAt) + '</span>'
  $('sources').innerHTML = icon(data.offline || mismatchCount() ? 'warn' : 'merged') +
    (data.offline ? 'GitHub 离线 · 查看来源' : mismatchCount() ? mismatchCount() + ' 项清单状态差异' : '查看数据来源') +
    '<div class="spacer"></div>' + icon('arrow')
  $('filters').innerHTML = (groupFilter ? chip('group', '模块 ' + groupFilter) : '') +
    (statusFilter ? chip('status', states[statusFilter][0]) : '')
}

function mismatchCount() {
  return tasks.filter(t => t.mismatch).length
}

function chip(type, text) {
  return '<button data-filter="' + type + '">' + text + icon('close') + '</button>'
}

// Re-layer the visible subgraph. Order siblings near their predecessors,
// then center short columns so a chain runs through the middle of the board.
function layout(overview) {
  positions = new Map()
  const ranks = new Map()
  const layers = []
  for (const t of [...visible].sort((a, b) => a.rank - b.rank)) {
    const deps = t.deps.filter(id => ranks.has(id))
    const rank = Math.max(-1, ...deps.map(id => ranks.get(id))) + 1
    ranks.set(t.id, rank)
    ;(layers[rank] ||= []).push(t)
  }
  // Split a large set of independent results into a readable grid.
  if (layers.length === 1 && visible.length > 4) {
    const height = Math.ceil(visible.length / Math.ceil(Math.sqrt(visible.length * .65)))
    layers.length = 0
    for (let i = 0; i < visible.length; i += height) layers.push(visible.slice(i, i + height))
  }
  columns = viewport.clientWidth < 540 ? 1 : viewport.clientWidth < 810 ? 2 : viewport.clientWidth < 1280 ? 3 : 4
  // Keep tall later layers outside the initial reading area on short screens.
  const rowCount = n => Math.max(...layers.slice(0, n).map(layer => layer.length))
  if (columns > 3 && (rowCount(columns) - 1) * STEP + HEIGHT > viewport.clientHeight - 180) columns = 3
  homeRows = rowCount(columns)
  const scale = homeScale()
  vertical = overview && small() && layers.length >= 5 && viewport.clientHeight > viewport.clientWidth
  viewport.classList.toggle('vertical', vertical)
  pitch = vertical ? 188 : Math.max(290, (viewport.clientWidth / scale - WIDTH - 110) / Math.max(1, columns - 1))
  for (const [index, layer] of layers.entries()) {
    function center(t) {
      const upstream = t.deps.map(id => positions.get(id)).filter(Boolean)
      return upstream.reduce((sum, p) => sum + (vertical ? p.x : p.y), 0) / (upstream.length || 1)
    }
    layer.sort((a, b) => center(a) - center(b))
    layer.forEach((t, i) => {
      const offset = i - (layer.length - 1) / 2
      positions.set(t.id, vertical
        ? { x: offset * (WIDTH + 38), y: index * pitch }
        : { x: index * pitch, y: offset * STEP })
    })
  }
  links = visible.flatMap(t => t.deps.filter(id => positions.has(id)).map(from => ({ from, to: t.id })))
  extent = bounds(visible)
}

function bounds(list) {
  const points = list.map(t => positions.get(t.id))
  const xs = points.map(p => p.x)
  const ys = points.map(p => p.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return { left, top, w: Math.max(...xs) - left + WIDTH, h: Math.max(...ys) - top + HEIGHT }
}

function homeScale() {
  return Math.max(.72, Math.min(1.12, (viewport.clientHeight - 154) / ((homeRows - 1) * STEP + HEIGHT)))
}

function frame(box, scale) {
  zoom = Math.max(.02, scale)
  x = (viewport.clientWidth - box.w * zoom) / 2 - box.left * zoom
  y = (viewport.clientHeight - box.h * zoom) / 2 - box.top * zoom
  transform()
}

function fit(reflow = true) {
  if (!visible.length) return
  if (reflow && !vertical && small()) {
    layout(true)
    drawNodes()
    connections()
    minimap()
  }
  const margin = small() ? 32 : 72
  const reserved = small() && (statusFilter || groupFilter) ? 210 : 180
  frame(extent, Math.min(1.05, (viewport.clientWidth - margin) / extent.w, Math.max(120, viewport.clientHeight - reserved) / extent.h))
  $('fit').classList.add('active')
}

function home() {
  if (!visible.length) return
  const colCount = Math.min(columns, 1 + Math.round((extent.w - WIDTH) / pitch))
  const w = (colCount - 1) * pitch + WIDTH
  frame({ left: 0, top: 0, w, h: HEIGHT }, Math.min(homeScale(), (viewport.clientWidth - 72) / w))
  $('home').classList.add('active')
}

function transform() {
  $('home').classList.remove('active')
  $('fit').classList.remove('active')
  $('world').style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')'
  $('world').className = zoom < .32 ? 'tiny compact' : zoom < .65 ? 'compact' : ''
  viewport.style.backgroundSize = Math.max(12, 22 * zoom) + 'px ' + Math.max(12, 22 * zoom) + 'px'
  viewport.style.backgroundPosition = x + 'px ' + y + 'px'
  $('percent').textContent = Math.round(zoom * 100) + '%'
  const rect = $('viewBox')
  if (rect) {
    rect.setAttribute('x', -x / zoom)
    rect.setAttribute('y', -y / zoom)
    rect.setAttribute('width', viewport.clientWidth / zoom)
    rect.setAttribute('height', viewport.clientHeight / zoom)
  }
}

function scaleTo(next, cx = viewport.clientWidth / 2, cy = viewport.clientHeight / 2) {
  const scale = Math.max(.02, Math.min(2, next))
  x = cx - (cx - x) * scale / zoom
  y = cy - (cy - y) * scale / zoom
  zoom = scale
  transform()
}

function meta(t) {
  if (t.followUp) return icon('review') + '后续 #' + t.followUp.number + '<span class="' + t.followUp.ci + '">CI ' + ciLabels[t.followUp.ci] + '</span>'
  if (t.pr) return icon('review') + 'PR #' + t.pr.number + '<span class="' + t.pr.ci + '">' +
    (t.pr.ci === 'passed' ? icon('merged') : '') + 'CI ' + ciLabels[t.pr.ci] + '</span>'
  if (!t.deps.length) return icon('branch') + '无前置任务'
  const met = t.deps.length - t.waiting.length
  return icon('arrange') + '依赖 ' + met + ' / ' + t.deps.length +
    '<span>' + t.deps.map(id => '<i class="' + (t.waiting.includes(id) ? '' : 'met') + '"></i>').join('') + '</span>'
}

function place(id) {
  const p = positions.get(id)
  $(id).style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)'
}

function drawNodes() {
  $('nodes').innerHTML = visible.map(t => {
    const ports = (t.deps.some(id => positions.has(id)) ? ' in' : '') + (t.next.some(id => positions.has(id)) ? ' out' : '')
    return '<button class="node ' + t.status + ports + (t.id.includes('-') ? ' batch' : '') + '" id="' + t.id + '" style="--color:' + states[t.status][1] +
      ';width:' + WIDTH + 'px;height:' + HEIGHT + 'px" title="' + t.id + ' · ' + esc(t.title) + '">' +
      '<span class="row"><b>' + t.id + '</b>' + badge(t.status) + '</span><strong>' + esc(t.title) +
      '</strong><footer>' + meta(t) + '</footer></button>'
  }).join('')
  visible.forEach(t => place(t.id))
}

function route(from, to) {
  // Route in rank/cross-rank coordinates, then transpose the SVG on portrait screens.
  const axis = p => vertical ? { x: p.y, y: p.x } : p
  const length = vertical ? HEIGHT : WIDTH
  const breadth = vertical ? WIDTH : HEIGHT
  const a = axis(positions.get(from))
  const b = axis(positions.get(to))
  const sx = a.x + length + 4
  const sy = a.y + breadth / 2
  const tx = b.x - 6
  const ty = b.y + breadth / 2
  const bend = Math.max(40, (tx - sx) * .47)
  if (b.x - a.x < pitch * 1.5) return 'M' + sx + ',' + sy + ' C' + [sx + bend, sy, tx - bend, ty, tx, ty].join(' ')
  // At each intervening column, route through the nearest free row gap.
  const stops = [{ x: sx, y: sy }]
  for (let left = a.x + pitch; left < b.x - length; left += pitch) {
    let lane = sy + (ty - sy) * (left - a.x) / (b.x - a.x)
    for (const point of positions.values()) {
      const p = axis(point)
      if (Math.abs(p.x - left) > 1 || lane < p.y - 10 || lane > p.y + breadth + 10) continue
      lane = p.y + (lane < p.y + breadth / 2 ? -16 : breadth + 16)
    }
    stops.push({ x: left - 12, y: lane }, { x: left + length + 12, y: lane })
  }
  stops.push({ x: tx, y: ty })
  return stops.reduce((path, p, index) => {
    if (!index) return path
    const prev = stops[index - 1]
    const mid = (prev.x + p.x) / 2
    return path + ' C' + [mid, prev.y, mid, p.y, p.x, p.y].join(' ')
  }, 'M' + sx + ',' + sy)
}

function related(id, direction, result = new Set()) {
  for (const other of byId.get(id)[direction]) {
    if (result.has(other)) continue
    result.add(other)
    related(other, direction, result)
  }
  return result
}

function connections() {
  if (!visible.length) return
  const up = selected && tracking !== 'down' ? related(selected, 'deps') : new Set()
  const down = selected && tracking !== 'up' ? related(selected, 'next') : new Set()
  for (const t of visible) {
    $(t.id).classList.toggle('dim', !!selected && selected !== t.id && !up.has(t.id) && !down.has(t.id))
    $(t.id).classList.toggle('selected', t.id === selected)
  }
  const colors = { muted: 'var(--edge)', merged: 'var(--edge-merged)', ready: 'var(--edge-ready)', up: 'var(--up)', down: 'var(--down)' }
  const markers = Object.entries(colors).map(([name, color]) =>
    '<marker id="tip-' + name + '" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4 0 8Z" fill="' + color + '"/></marker>')
  const paths = links.map(({ from, to }) => {
    const state = byId.get(from).status
    const mode = selected ? up.has(from) && (to === selected || up.has(to)) ? 'up'
      : down.has(to) && (from === selected || down.has(from)) ? 'down' : 'muted'
      : ['merged', 'ready'].includes(state) ? state : 'muted'
    const opacity = mode === 'muted' ? selected ? .13 : .63 : selected ? 1 : mode === 'ready' ? .54 : .85
    const transpose = vertical ? 'transform="matrix(0 1 1 0 0 0)" ' : ''
    return '<path ' + transpose + 'data-from="' + from + '" data-to="' + to + '" d="' + route(from, to) + '" fill="none" stroke="' + colors[mode] + '" opacity="' + opacity +
      '" stroke-width="' + (mode === 'up' || mode === 'down' ? 2.4 : 1.6) + '" marker-end="url(#tip-' + mode + ')"/>'
  })
  $('edges').innerHTML = '<defs>' + markers.join('') + '</defs>' + paths.join('')
}

function minimap() {
  const { left, top, w, h } = extent
  $('mini').setAttribute('viewBox', [left - 190, top - 160, w + 380, h + 320].join(' '))
  $('mini').innerHTML = visible.map(t => {
    const p = positions.get(t.id)
    return '<rect x="' + p.x + '" y="' + p.y + '" width="210" height="106" rx="24" fill="' +
      (t.status === 'blocked' ? 'var(--mini-blocked)' : states[t.status][1]) + '"/>'
  }).join('') + '<rect id="viewBox" rx="40" stroke="var(--mini-outline)" stroke-width="1" vector-effect="non-scaling-stroke" fill="var(--mini-fill)"/>'
}

function showDetails() {
  const t = byId.get(selected)
  inspector.hidden = !t
  if (!t) return
  const pr = t.pr
  const ref = 'https://github.com/' + data.repository + '/pull/'
  function neighbors(ids) {
    return ids.map(id => {
      const other = byId.get(id)
      return '<button data-go="' + id + '" class="neighbor" style="--color:' + states[other.status][1] +
        '">' + icon(other.status) + '<b>' + id + '</b>' + esc(other.title) + '</button>'
    }).join('') || '<p>无</p>'
  }
  const track = [['both', '全部路径'], ['up', '上游 ' + related(t.id, 'deps').size], ['down', '下游 ' + related(t.id, 'next').size]]
  inspector.innerHTML = '<div class="heading" style="--color:' + states[t.status][1] + '"><b>' + t.id + '</b>' + badge(t.status) +
    '<button id="close" class="square" title="关闭详情">' + icon('close') + '</button></div>' +
    '<h3>' + esc(t.title) + '</h3><h2>' + esc(data.groups[t.group]) + '</h2><p>' + esc(t.description) + '</p>' +
    (pr ? '<section><a href="' + ref + pr.number + '" target="_blank" rel="noreferrer">PR #' + pr.number + ' ' +
      (pr.merged ? '已合并' : pr.draft ? '草稿' : '待合并') + icon('link') + '</a><p>CI ' + ciLabels[pr.ci] +
      (reviews[pr.review] ? ' · ' + reviews[pr.review] : '') + '</p></section>' : '') +
    (t.followUp ? '<p><a href="' + ref + t.followUp.number + '" target="_blank" rel="noreferrer">后续 PR #' +
      t.followUp.number + icon('link') + '</a> · CI ' + ciLabels[t.followUp.ci] + '</p>' : '') +
    (t.branch ? '<p>' + esc(t.branch) + '<br>' + esc(t.commit) + (t.worktree ? ' · 本地工作区' : '') + '</p>' : '') +
    (t.mismatch ? '<p class="warn">TASK.md 勾选与 PR 合并状态不一致</p>' : '') +
    '<div class="track">' + track.map(([k, label]) => '<button data-track="' + k + '" aria-pressed="' + (k === tracking) + '" class="' +
      (k === tracking ? 'active' : '') + '">' + label + '</button>').join('') + '</div>' +
    '<p>绿色为上游，紫色为下游。' + (visible.length < tasks.length ? '画布仅高亮筛选内的任务。' : '') + '</p>' +
    '<section><h2>直接依赖 · 已完成 ' + (t.deps.length - t.waiting.length) + '/' + t.deps.length + '</h2>' +
    neighbors(t.deps) + '</section><section><h2>直接下游 · ' + t.next.length + '</h2>' + neighbors(t.next) + '</section>'
}

function select(id, direction = 'both') {
  if (id && (!positions.has(id) || $('search').value)) {
    const filters = { query: $('search').value, statusFilter, groupFilter }
    reset()
    returnFilters = filters
  }
  if (!id && returnFilters) {
    $('search').value = returnFilters.query
    statusFilter = returnFilters.statusFilter
    groupFilter = returnFilters.groupFilter
    render()
    return
  }
  if (id && !selected) previousView = { zoom, x, y, mode: document.querySelector('.tools .active')?.id }
  if (!id && selected && previousView) {
    zoom = previousView.zoom
    x = previousView.x
    y = previousView.y
    transform()
    if (previousView.mode) $(previousView.mode).classList.add('active')
  }
  selected = id
  tracking = direction
  showDetails()
  if (id) {
    inspector.scrollTop = 0
    const p = positions.get(id)
    const width = viewport.clientWidth - (small() ? 0 : 334)
    const height = viewport.clientHeight - (small() ? inspector.offsetHeight : 0)
    zoom = Math.max(.69, Math.min(1.02, (width - 40) / (2 * pitch + WIDTH)))
    if (small()) zoom = Math.min(1, width / (WIDTH + 60))
    const inset = Math.max(0, (width - (2 * pitch + WIDTH) * zoom) / 2)
    const center = width / 2 - (p.x + WIDTH / 2) * zoom
    x = extent.w * zoom < width ? (width - extent.w * zoom) / 2 - extent.left * zoom :
      Math.min(inset - extent.left * zoom, Math.max(center, width - inset - (extent.left + extent.w) * zoom))
    y = height / 2 - (p.y + HEIGHT / 2) * zoom + (small() ? 36 : 0)
    if (!small()) {
      const task = byId.get(id)
      const neighbors = new Set([id, ...task.deps, ...task.next])
      const box = bounds(visible.filter(item => neighbors.has(item.id)))
      if (box.h * zoom <= height - 150) {
        y = Math.max(76 - box.top * zoom, Math.min(y, height - 74 - (box.top + box.h) * zoom))
      }
    }
    transform()
  }
  connections()
}

function render(overview = false) {
  returnFilters = null
  const q = $('search').value.trim().toLowerCase()
  visible = tasks.filter(t => (!statusFilter || t.status === statusFilter) &&
    (!groupFilter || groupFilter === t.group) && (t.id + ' ' + t.title).toLowerCase().includes(q))
  selected = null
  inspector.hidden = true
  sidebar()
  $('empty').hidden = !!visible.length
  $('summary').hidden = !visible.length
  $('map').hidden = !visible.length
  document.querySelectorAll('.zoom button:not(#help):not(#fullscreen),#fit').forEach(button => {
    button.disabled = !visible.length
  })
  if (!visible.length) {
    links = []
    positions = new Map()
    $('nodes').replaceChildren()
    $('edges').replaceChildren()
    $('empty').innerHTML = '没有匹配的任务<br><button id="reset">清除筛选</button>'
    $('reset').onclick = reset
    return
  }
  const overviewMode = overview === true || !!(q || statusFilter || groupFilter)
  layout(overviewMode)
  $('summary').textContent = visible.length + ' 个任务 · ' + links.length + ' 条依赖'
  drawNodes()
  connections()
  minimap()
  if (overviewMode) fit(false)
  else home()
}

function reset() {
  $('search').value = statusFilter = groupFilter = ''
  render()
}

function load(graph) {
  data = graph
  tasks = data.tasks
  byId = new Map(tasks.map(t => [t.id, t]))
  for (const task of tasks) task.next = tasks.filter(t => t.deps.includes(task.id)).map(t => t.id)
  const id = selected
  const filters = returnFilters
  const direction = tracking
  const overview = selected ? previousView?.mode === 'fit' : $('fit').classList.contains('active')
  if (!states[statusFilter]) statusFilter = ''
  if (!data.groups[groupFilter]) groupFilter = ''
  render(overview)
  if (id && visible.some(t => t.id === id)) {
    select(id, direction)
    returnFilters = filters
  }
}

function dialog(title, text) {
  $('modal').innerHTML = '<h3>' + title + '</h3>' + text
  document.querySelector('dialog').showModal()
}

function sources() {
  const diff = tasks.filter(t => t.mismatch).map(t => t.id).join('、')
  dialog('数据来源', '<p>任务和直接依赖来自当前工作区的 TASK.md。Git 提供本地分支和工作区，GitHub 提供合入 main 的 PR、评审和检查结果。</p>' +
    '<p>GitHub · ' + esc(data.repository) + '<br>最近同步 ' + time(data.remote.syncedAt) + '<br>本地采集 ' + time(data.generatedAt) + '</p>' +
    (diff ? '<p>清单勾选与 PR 状态不一致<br>' + diff + '。本工具不会改写清单。</p>' : '') +
    (data.offline ? '<p>连接失败，' + (data.remote.syncedAt ? '使用上次 GitHub 数据。' : '仅展示本地推断。') + '请检查 gh 登录与网络。</p>' : '') +
    '<p>本地更新快照请运行 <kbd>npm run graph:refresh</kbd></p>')
}

async function refresh() {
  if (isFile) return location.reload()
  $('refresh').disabled = true
  try {
    const response = await fetch('/refresh', { method: 'POST', headers: { 'X-Task-Graph': 'refresh' } })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)
    load(result)
    toast(data.offline ? 'GitHub 离线，当前数据可能过期' : '已同步 ' + tasks.length + ' 个任务')
  } catch {
    toast('刷新失败，已保留原视图。请检查本地服务和 TASK.md')
  } finally {
    $('refresh').disabled = false
  }
}

function bindControls() {
  $('statuses').onclick = e => {
    const key = e.target.closest('button')?.dataset.key
    if (key === undefined) return
    $('sidebar').classList.remove('open')
    if (!key) return reset()
    statusFilter = statusFilter === key ? '' : key
    render()
  }
  $('groups').onclick = e => {
    const key = e.target.closest('button')?.dataset.key
    if (!key) return
    $('sidebar').classList.remove('open')
    groupFilter = groupFilter === key ? '' : key
    render()
  }
  $('filters').onclick = e => {
    const key = e.target.closest('button')?.dataset.filter
    if (key === 'group') groupFilter = ''
    if (key === 'status') statusFilter = ''
    render()
  }
  $('search').oninput = () => render()
  $('home').onclick = reset
  $('fit').onclick = () => { if (selected) select(null); fit() }
  $('arrange').onclick = () => render()
  $('minus').onclick = () => scaleTo(zoom / 1.25)
  $('plus').onclick = () => scaleTo(zoom * 1.25)
  $('percent').onclick = () => scaleTo(1)
  $('sync').onclick = $('sources').onclick = sources
  $('refresh').onclick = refresh
  $('menu').onclick = () => $('sidebar').classList.toggle('open')
  $('fullscreen').hidden = !document.fullscreenEnabled
  $('fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      toast('浏览器未允许全屏')
    }
  }
  $('help').onclick = () => dialog('画布操作', '<p>箭头从前置任务指向后续任务，手机竖屏全图从上向下读。拖动空白处平移，拖动卡片调整位置。滚轮或双指缩放，点击小地图快速定位。</p><p>点击任务查看上下游，点击空白处或按 Esc 关闭。工作视图清除筛选并回到起点，全图适应当前筛选。</p><p>⌘ / Ctrl + K 搜索，回车打开第一项。焦点在画布上时可用方向键移动，+ / − 缩放。</p>')
  inspector.onclick = e => {
    const button = e.target.closest('button')
    if (!button) return
    if (button.id === 'close') select(null)
    if (button.dataset.go) select(button.dataset.go)
    if (button.dataset.track) {
      tracking = button.dataset.track
      for (const tab of inspector.querySelectorAll('[data-track]')) {
        tab.classList.toggle('active', tab.dataset.track === tracking)
        tab.setAttribute('aria-pressed', tab.dataset.track === tracking)
      }
      connections()
    }
  }
  document.onkeydown = e => {
    if (document.querySelector('dialog').open) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      $('sidebar').classList.remove('open')
      $('search').focus()
      $('search').select()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if ($('sidebar').classList.contains('open')) return $('sidebar').classList.remove('open')
      if (selected) select(null)
      else reset()
    } else if (e.target === $('search')) {
      if (e.key === 'Enter' && !e.isComposing && visible.length) {
        e.target.blur()
        select(visible[0].id)
      }
    } else if (!e.metaKey && !e.ctrlKey && visible.length) {
      if (['+', '='].includes(e.key)) scaleTo(zoom * 1.2)
      if (e.key === '-') scaleTo(zoom / 1.2)
      if (e.key.startsWith('Arrow') && viewport.contains(e.target)) {
        e.preventDefault()
        x += ({ ArrowLeft: 70, ArrowRight: -70 })[e.key] || 0
        y += ({ ArrowUp: 70, ArrowDown: -70 })[e.key] || 0
        transform()
      }
    }
  }
}

function bindCanvas() {
  let drag
  const fingers = new Map()
  // Highlight immediate neighbors without disturbing the pinned path selection.
  $('nodes').onpointerover = e => {
    const node = e.target.closest('.node')
    if (!node || drag || selected || e.pointerType !== 'mouse') return
    for (const edge of $('edges').querySelectorAll('path[data-from]')) {
      edge.classList.toggle('faint', edge.dataset.from !== node.id && edge.dataset.to !== node.id)
    }
  }
  $('nodes').onpointerout = e => {
    if (!e.target.closest('.node')?.contains(e.relatedTarget)) {
      for (const edge of $('edges').querySelectorAll('.faint')) edge.classList.remove('faint')
    }
  }
  function pinch() {
    const [a, b] = fingers.values()
    const box = viewport.getBoundingClientRect()
    return {
      gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      cx: (a.clientX + b.clientX) / 2 - box.left,
      cy: (a.clientY + b.clientY) / 2 - box.top
    }
  }
  viewport.onfocusin = e => {
    if (!e.target.matches('.node:focus-visible')) return
    const p = positions.get(e.target.id)
    const width = viewport.clientWidth - (selected && !small() ? 334 : 0)
    if (p.x * zoom + x < 0 || (p.x + WIDTH) * zoom + x > width ||
        p.y * zoom + y < 70 || (p.y + HEIGHT) * zoom + y > viewport.clientHeight - 70) {
      x = width / 2 - (p.x + WIDTH / 2) * zoom
      y = viewport.clientHeight / 2 - (p.y + HEIGHT / 2) * zoom
      transform()
    }
  }
  viewport.onpointerdown = e => {
    if (!visible.length || e.button !== 0 || fingers.size >= 2) return
    $('sidebar').classList.remove('open')
    viewport.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, e)
    const id = e.target.closest('.node')?.id
    if (fingers.size === 2) {
      drag = { ...pinch(), moved: true }
    } else {
      drag = { id, left: e.clientX, top: e.clientY, origin: id ? { ...positions.get(id) } : { x, y } }
    }
  }
  viewport.onpointermove = e => {
    if (!drag || !fingers.has(e.pointerId)) return
    fingers.set(e.pointerId, e)
    if (fingers.size >= 2) {
      const next = pinch()
      if (drag.gap) {
        x += next.cx - drag.cx
        y += next.cy - drag.cy
        scaleTo(zoom * next.gap / drag.gap, next.cx, next.cy)
      }
      Object.assign(drag, next)
      return
    }
    if (!drag.origin) return
    const dx = e.clientX - drag.left
    const dy = e.clientY - drag.top
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    if (drag.id) {
      if (!positions.has(drag.id)) return
      positions.set(drag.id, { x: drag.origin.x + dx / zoom, y: drag.origin.y + dy / zoom })
      place(drag.id)
      connections()
    } else {
      x = drag.origin.x + dx
      y = drag.origin.y + dy
      transform()
    }
  }
  viewport.onlostpointercapture = viewport.onpointercancel = viewport.onpointerup = e => {
    if (!fingers.delete(e.pointerId) || !drag || fingers.size) return
    if (drag.id && !positions.has(drag.id)) {
      drag = null
      return
    }
    if (e.type === 'pointerup' && !drag.moved) select(drag.id || null)
    else if (drag.id) {
      extent = bounds(visible)
      minimap()
      transform()
    }
    drag = null
  }
  viewport.onclick = e => {
    if (e.detail === 0 && e.target.closest('.node')) select(e.target.closest('.node').id)
  }
  viewport.addEventListener('wheel', e => {
    e.preventDefault()
    if (!visible.length) return
    const box = viewport.getBoundingClientRect()
    scaleTo(zoom * Math.exp(-e.deltaY * .0025), e.clientX - box.left, e.clientY - box.top)
  }, { passive: false })
  const mini = $('mini')
  mini.onpointerdown = mini.onpointermove = e => {
    if (e.type === 'pointerdown') mini.setPointerCapture(e.pointerId)
    if (!mini.hasPointerCapture(e.pointerId)) return
    const point = mini.createSVGPoint()
    point.x = e.clientX
    point.y = e.clientY
    const p = point.matrixTransform(mini.getScreenCTM().inverse())
    x = viewport.clientWidth / 2 - p.x * zoom
    y = viewport.clientHeight / 2 - p.y * zoom
    transform()
  }
}

document.querySelectorAll('[data-icon]').forEach(el => {
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon))
  if (el.title) el.setAttribute('aria-label', el.title)
})
$('dismiss').onclick = () => document.querySelector('dialog').close()
if (data) {
  if (isFile) $('refresh').innerHTML = icon('refresh') + '重载快照'
  bindControls()
  bindCanvas()
  load(data)
  let dimensions = [viewport.clientWidth, viewport.clientHeight].join()
  new ResizeObserver(() => {
    const next = [viewport.clientWidth, viewport.clientHeight].join()
    if (dimensions === next) return
    dimensions = next
    load(data)
  }).observe(viewport)
} else {
  $('empty').hidden = false
  $('empty').innerHTML = '尚未生成任务快照<br>在项目根目录运行 <kbd>npm run graph</kbd> 并打开终端显示的地址。'
  $('refresh').onclick = () => location.reload()
}
