// Must be read before the page changes: this is the whole app, ready to save as a file.
const pristine = `<!doctype html>\n${document.documentElement.outerHTML}`

import './style.css'
import { checkView } from './ui/checkView'
import { siteView } from './ui/siteView'
import { $ } from './ui/util'

const TERMS = 'https://equinoropendata.blob.core.windows.net/disclaimers/HRS%20and%20Terms%20and%20conditions%20for%20license%20to%20data%20-%20Volve.pdf'
$('#app').innerHTML = `
  <header>
    <a class="brand" href="#site"><svg viewBox="0 0 32 32" aria-hidden="true"><path class="s" d="M2 11q14-9 28 0M2 18q14-9 28 0M2 25q14-9 28 0"/><path class="b" d="M16 2v27"/></svg>Wellwright</a>
    <nav aria-label="Tools"><a href="#site">Where to drill</a><a href="#check">When to stop</a></nav>
    <button class="button" id="save">Download the app</button>
  </header>
  <main><div id="site"></div><div id="check" hidden></div></main>
  <footer>
    <p>Contains data from the Volve field, made available by Equinor and the former Volve licence partners (ExxonMobil Exploration &amp; Production Norway AS and Bayerngas Norge AS) under these <a href="${TERMS}">terms and conditions</a>. The data was reshaped for this page; its values are unchanged. They have not reviewed or endorsed Wellwright.</p>
    <p>A learning project for comparing ideas. Not investment or engineering advice.</p>
  </footer>`

const open = new Set<string>()
function show() {
  const tab = location.hash === '#check' ? 'check' : 'site'
  for (const id of ['site', 'check']) $(`#${id}`).hidden = id !== tab
  document.querySelectorAll('nav a').forEach((a) => (a.getAttribute('href') === `#${tab}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')))
  document.title = tab === 'site' ? 'Wellwright: where to drill' : 'Wellwright: when to stop'
  if (!open.has(tab)) {
    open.add(tab)
    ;(tab === 'site' ? siteView : checkView)($(`#${tab}`))
  }
  scrollTo(0, 0)
}
addEventListener('hashchange', show)
show()

$('#save').onclick = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([pristine], { type: 'text/html' }))
  a.download = 'wellwright.html'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
