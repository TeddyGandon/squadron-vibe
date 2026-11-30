// Takes the README screenshots from the built app (dist/) in demo mode (fake data, see src/demo.ts).
//   npm run build && npx electron scripts/screenshots.cjs
// Writes screenshots/*.png at 1440×900, 2x.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const OUT = path.join(__dirname, '..', 'screenshots')
const INDEX = path.join(__dirname, '..', 'dist', 'index.html')

// A throwaway profile: the screenshots never see (or change) the desktop app's data.
// English dates, whatever the system locale.
app.commandLine.appendSwitch('lang', 'en-US')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'squadron-vibe-shots-')))

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function open(window, search) {
  await window.loadFile(INDEX, { search: `demo&project=acme/pantry${search}` })
  await wait(1200)
}

async function shot(window, name) {
  await wait(600)
  const image = await window.webContents.capturePage()
  fs.writeFileSync(path.join(OUT, `${name}.png`), image.toPNG())
  console.log(`screenshots/${name}.png`)
}

const run = (window, js) => window.webContents.executeJavaScript(`(async () => { ${js} })()`)

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const window = new BrowserWindow({
    enableLargerThanScreen: true,
    width: 1440,
    height: 900,
    useContentSize: true,
    show: false,
    backgroundColor: '#0b1120',
    // Offscreen: the page is not limited to the screen's size and is always fully painted.
    webPreferences: { contextIsolation: true, sandbox: true, offscreen: { deviceScaleFactor: 2 } },
  })

  // 1. Board: In Progress unfolded, two issues queued.
  await open(window, '')
  await run(window, `localStorage.setItem('squadron-ide:folded-columns', JSON.stringify(['refinement', 'review', 'testing', 'done']))`)
  await open(window, '')
  await shot(window, '1-board')

  // 2. Editing an issue sent back by the requirements check, with the docs open beside it.
  await open(window, '')
  await run(
    window,
    `
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const set = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })) }
    ;[...document.querySelectorAll('.card')].find((c) => c.textContent.includes('Dietary filters')).click()
    await wait(500)
    ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Edit').click()
    await wait(800)
    const proposed = document.getElementById('f-proposed_behavior')
    set(proposed, proposed.value + '\\n\\nDiets offered: **Vegetarian**, **Vegan**, **Gluten-free**, **Dairy-free**, **Nut-free**. When several chips are selected, a recipe must match all of them (AND).')
    const criteria = document.getElementById('f-acceptance_criteria')
    set(criteria, criteria.value + '\\n- [ ] Given I select Vegan and Gluten-free, then only recipes matching both are shown.\\n- [ ] A recipe\\'s diets are computed from the allergens and \`animal\` field of its ingredients in the catalog; no field is added to recipes.')
    set(document.getElementById('f-scope'), 'Author-entered diet tags are out of scope.')
    const search = document.querySelector('.editor__docs .docs input[type=search]')
    set(search, 'allergens')
    await wait(300)
    document.querySelector('.editor__docs .result').click()
    await wait(300)
    document.activeElement?.blur()
    // Each field as tall as its text, so nothing is cut off in the picture.
    for (const area of document.querySelectorAll('.editor__form textarea')) area.style.height = area.scrollHeight + 4 + 'px'
    document.querySelector('.editor__form').scrollTop = 120
    `,
  )
  await shot(window, '2-issue-editor')

  // 3. Docs, with a search.
  await open(window, '&view=docs&doc=docs/features/shopping-list.md&q=units')
  await shot(window, '3-docs')

  // 4. Timeline.
  await open(window, '&view=timeline')
  await shot(window, '4-timeline')

  app.quit()
})
