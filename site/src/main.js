// Everything here is an extra: the words, the picture and the commands are in the page.
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)]

const bar = $('.bar'), story = $('.story'), canvas = $('.story canvas'), stage = $('.stage'), foot = $('footer'), night = $('.night-scene'), steps = $$('.step')
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const live = !calm && !!document.createElement('canvas').getContext('webgl2')
let flock

function onScroll() {
  const r = story.getBoundingClientRect()
  const dark = foot.getBoundingClientRect().top < 40
  bar.classList.toggle('dark', dark); bar.classList.toggle('solid', r.bottom < 70 && !dark)
  if (!live) return
  const x = Math.min(1, Math.max(0, -r.top / (r.height - innerHeight))) * (steps.length - 1)
  const now = Math.round(x)
  steps.forEach((s, i) => s.classList.toggle('on', i === now))
  stage.classList.toggle('night', now === steps.length - 1)
  flock?.to(x)
}
if (live) story.classList.add('live')
addEventListener('scroll', onScroll, { passive: true })
addEventListener('resize', onScroll)
onScroll()

if (live) {
  const load = async () => {
    try {
      flock = await (await import('./scene.js')).start(canvas)
      onScroll(); flock.draw(performance.now()); canvas.classList.add('ready')
      // One scene for the whole page: it moves down to the footer when that comes into view.
      const seen = new Map()
      const go = () => flock.run([...seen.values()].some(Boolean) && !document.hidden)
      const io = new IntersectionObserver((list) => {
        for (const e of list) seen.set(e.target, e.isIntersecting)
        const home = seen.get(night) && !seen.get(story) ? night : stage
        if (canvas.parentElement !== home) {
          home === night ? night.append(canvas) : stage.insertBefore(canvas, $('.steps'))
          flock.cut(); flock.draw(performance.now())
        }
        go()
      })
      io.observe(story); io.observe(night)
      document.addEventListener('visibilitychange', go)
    } catch (e) { console.warn('The 3D scene did not start; the picture stays.', e) }
  }
  // After the first picture is on screen. A phone waits for a touch or a scroll (or six seconds): the
  // picture shows the same flock, and setting up the scene holds a slow phone for a moment.
  let begun = false
  const begin = () => { if (!begun) { begun = true; (window.requestIdleCallback ?? setTimeout)(load, { timeout: 300 }) } }
  const soon = () => {
    if (innerWidth > 860) return begin()
    for (const e of ['touchstart', 'scroll', 'pointerdown', 'keydown']) addEventListener(e, begin, { once: true, passive: true })
    setTimeout(begin, 6000)
  }
  if (document.readyState === 'complete') soon(); else addEventListener('load', soon)
}

const pick = (tabs, t) => tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $('#' + x.getAttribute('aria-controls')).hidden = !on })
for (const list of $$('[role=tablist]')) {
  const tabs = $$('[role=tab]', list)
  pick(tabs, tabs[0])
  tabs.forEach((t, i) => {
  t.addEventListener('click', () => pick(tabs, t))
  t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; pick(tabs, n); n.focus() } })
  })
}
const ua = navigator.userAgent, tabs = $$('.tabs [role=tab]')
pick(tabs, /Windows/.test(ua) ? tabs[1] : /Linux|X11/.test(ua) && !/Android/.test(ua) ? tabs[2] : tabs[0])

$$('.copy').forEach((b) => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied' }
  catch { getSelection().selectAllChildren(b.previousElementSibling); b.textContent = 'Press copy' }
  setTimeout(() => { b.textContent = 'Copy' }, 1800)
}))

// Two small sounds, made here: the app plays the system's own, which are not ours to hand out.
let audio
const NOTES = { done: [[1319, 0, 1.1], [1976, 0.02, 0.7], [2637, 0.03, 0.4]], wait: [[880, 0, 0.35], [1175, 0.16, 0.7]] }
$$('.play').forEach((b) => b.addEventListener('click', () => {
  audio ??= new AudioContext(); audio.resume()
  for (const [hz, at, long] of NOTES[b.dataset.sound]) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + 0.02 + at
    o.frequency.value = hz
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + long)
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + long)
  }
  b.classList.remove('rung'); void b.offsetWidth; b.classList.add('rung')
}))

// The menu bar: the strip and the named buttons choose the same thing. Once, when it comes into
// view, it goes through the panels by itself; a press or a key ends that.
const desk = $('.desk'), picks = $$('.picks button'), strip = $$('.mbar button')
const show = (i) => { pick(picks, picks[i]); mark() }
const mark = () => strip.forEach((b) => b.classList.toggle('on', $('#' + b.dataset.for).getAttribute('aria-selected') === 'true'))
const mine = () => { desk.classList.remove('tour'); desk.classList.add('touched') }
strip.forEach((b, i) => b.addEventListener('click', () => { mine(); show(i) }))
picks.forEach((b) => { b.addEventListener('click', () => { mine(); mark() }); b.addEventListener('keydown', () => { mine(); mark() }) })
desk.addEventListener('pointerdown', mine)
$$('.spans button').forEach((b) => b.addEventListener('click', () => { $('#p-tokens img').src = b.dataset.src }))
if (!calm) {
  picks.forEach((b, i) => $('i', b).addEventListener('animationend', () => {
    if (!desk.classList.contains('tour')) return
    const next = (i + 1) % picks.length
    if (!next) desk.classList.remove('tour')
    show(next)
  }))
  const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) { near.disconnect(); if (!desk.classList.contains('touched')) desk.classList.add('tour') } }, { threshold: innerWidth > 860 ? 0.6 : 0.35 })
  near.observe(desk)
}
// The panels' pictures, fetched as the section comes near, so a press shows its panel at once.
const ready = []
const early = new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) return
  early.disconnect()
  for (const src of [...$$('.panel img').map((i) => i.src), ...$$('.spans button').map((b) => b.dataset.src)]) ready.push(Object.assign(new Image(), { src }))
}, { rootMargin: '600px' })
early.observe(desk)
