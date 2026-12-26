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

const tabs = $$('[role=tab]')
const pick = (t) => tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $('#' + x.getAttribute('aria-controls')).hidden = !on })
tabs.forEach((t, i) => {
  t.addEventListener('click', () => pick(t))
  t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus() } })
})
const ua = navigator.userAgent
pick(/Windows/.test(ua) ? tabs[1] : /Linux|X11/.test(ua) && !/Android/.test(ua) ? tabs[2] : tabs[0])

$$('.copy').forEach((b) => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied' }
  catch { getSelection().selectAllChildren(b.previousElementSibling); b.textContent = 'Press copy' }
  setTimeout(() => { b.textContent = 'Copy' }, 1800)
}))
